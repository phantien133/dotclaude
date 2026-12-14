import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleDocDir, resolveDocPaths } from './docs-manifest.ts';
import { evaluatePhase, runChecks, runDocGate, type EvalResult } from './evaluate.ts';
import { git, isIgnored, currentBranch, repoDir } from './git.ts';
import {
  appendEvent,
  clearSignal,
  currentTask,
  readEvents,
  readSignal,
  readState,
  rel,
  setCurrentTask,
  taskDir,
  writeState,
  type Project,
  type Signal,
} from './io.ts';
import { acquire, lockDir, release, status as lockStatus } from './lock.ts';
import {
  PHASES,
  PHASE_DEFS,
  PhaseIdSchema,
  applyEvaluation,
  applySignal,
  block,
  initialState,
  resetTo,
  type HumanSignal,
  type MachineContext,
  type WorkflowState,
} from './machine.ts';
import { taskSlug } from './text.ts';

export interface Out {
  code: 0 | 1 | 2; // 0 ok · 1 error · 2 refused (gate / provenance)
  body: Record<string, unknown>;
}

const ok = (body: Record<string, unknown>): Out => ({ code: 0, body });
const err = (error: string, extra: Record<string, unknown> = {}): Out => ({ code: 1, body: { error, ...extra } });
const refuse = (error: string, extra: Record<string, unknown> = {}): Out => ({ code: 2, body: { refused: error, ...extra } });

// ── Machine context ───────────────────────────────────────────────────────────

export function machineContext(p: Project): MachineContext {
  return {
    now: () => new Date().toISOString(),
    condition: (c, s) => {
      switch (c) {
        case 'has_ui':
          return { run: s.flags.has_ui === true, reason: 'no UI scope' };
        case 'browser':
          if (s.flags.has_ui !== true) return { run: false, reason: 'no UI scope' };
          return { run: p.config.project.dev_server_command !== null, reason: 'project.dev_server_command is not set' };
        case 'docs':
          return { run: p.docs !== null || p.docsRoot !== null, reason: 'no docs manifest configured' };
        case 'acceptance':
          return {
            run: p.config.verify.acceptance || p.config.verify.visual !== false,
            reason: 'verify.acceptance and verify.visual are disabled',
          };
      }
    },
  };
}

// ── Cards (what the dispatcher shows / does next) ─────────────────────────────

export function phasesDir(): string {
  const env = process.env['WF_PHASES_DIR'];
  if (env !== undefined && env !== '') return env;
  const here = dirname(fileURLToPath(import.meta.url));
  for (const c of [resolve(here, '../../w-task/phases'), resolve(here, '../../claudekit/dotclaude/workflow/skills/w-task/phases')]) {
    if (existsSync(c)) return c;
  }
  return 'phases';
}

export function card(p: Project, s: WorkflowState, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const base = { task: s.task, title: s.title, phase: s.phase, status: s.status, task_dir: rel(p, taskDir(p, s.task)) };
  switch (s.status) {
    case 'working': {
      const def = PHASE_DEFS[s.phase];
      return {
        action: 'work',
        ...base,
        phase_title: def.title,
        prompt: join(phasesDir(), `${s.phase}.md`),
        outputs: def.outputs,
        code_edits: def.codeEdits,
        flags: s.flags,
        loop: s.loop,
        ...(s.phase === 'pr' && { notes: s.notes }),
        next_step: `Do the phase work, then run: wf done ${s.phase}`,
        ...extra,
      };
    }
    case 'awaiting_confirm':
      return { action: 'wait', ...base, gate: s.gate?.id, message: s.gate?.message, next_step: 'STOP. Show the message; the developer runs /w-task to continue.', ...extra };
    case 'awaiting_choice':
      return {
        action: 'choose',
        ...base,
        gate: s.gate?.id,
        message: s.gate?.message,
        choices: Object.fromEntries(Object.entries(s.gate?.choices ?? {}).map(([k, v]) => [k, v.label])),
        next_step: 'STOP. Show the choices; the developer replies with /w-task <key>.',
        ...extra,
      };
    case 'blocked':
      return { action: 'blocked', ...base, message: s.gate?.message, next_step: 'STOP. The developer resolves the blocker and runs /w-task.', ...extra };
    case 'complete':
      return { action: 'done', ...base, prs: s.prs, next_step: 'Task complete. Reprint the PR URLs; change nothing.', ...extra };
  }
}

function save(p: Project, s: WorkflowState, event: string, data: Record<string, unknown> = {}): void {
  writeState(p, s);
  appendEvent(p, s.task, event, { phase: s.phase, status: s.status, ...data });
}

function activeState(p: Project): WorkflowState | null {
  const t = currentTask(p);
  return t === null ? null : readState(p, t);
}

const CONTINUE_ARGS = new Set(['', 'continue']);

function consume(p: Project, sig: Signal): void {
  clearSignal(p);
  const t = currentTask(p);
  if (t !== null) appendEvent(p, t, 'signal_consumed', { nonce: sig.nonce, arg: sig.arg });
}

// ── Commands ──────────────────────────────────────────────────────────────────

/** Consume a pending human signal (if any) and say what to do next. */
export function next(p: Project): Out {
  const sig = readSignal(p);
  const advance = sig?.kind === 'advance' ? sig : null;
  const s = activeState(p);

  if (s === null || s.status === 'complete') {
    if (advance !== null && !CONTINUE_ARGS.has(advance.arg.trim())) {
      return ok({
        action: 'start',
        ref: advance.arg.trim(),
        next_step: 'Resolve the issue reference (title, ID, description), then run: wf task init --title "<title>" [--id <ISSUE-ID>]',
        ...(s !== null && { previous_task: s.task }),
      });
    }
    if (s !== null) return ok(card(p, s));
    return ok({ action: 'ask_ref', next_step: 'No active task. Ask the developer for an issue URL, #N or a title, to run as /w-task <ref>.' });
  }

  const ctx = machineContext(p);
  const arg = advance?.arg.trim() ?? null;

  if (s.status === 'working') {
    if (advance !== null) consume(p, advance);
    return ok(card(p, s, { resumed: true }));
  }

  let signal: HumanSignal | null = null;
  if (arg !== null) {
    if (s.status === 'awaiting_confirm' && CONTINUE_ARGS.has(arg)) signal = { kind: 'confirm' };
    if (s.status === 'blocked' && CONTINUE_ARGS.has(arg)) signal = { kind: 'unblock' };
    if (s.status === 'awaiting_choice' && arg !== '') signal = { kind: 'choice', key: arg.split(/\s+/)[0] ?? '' };
  }
  if (signal === null || advance === null) {
    const hint =
      arg !== null && arg !== ''
        ? 'The developer\'s /w-task argument is not an advance signal for this gate — answer it as a question and stay at the gate.'
        : undefined;
    return ok(card(p, s, hint !== undefined ? { hint } : {}));
  }
  const r = applySignal(s, signal, ctx);
  if (!r.ok) return ok(card(p, s, { hint: r.error }));
  consume(p, advance);
  save(p, r.state, 'human_signal', { signal: signal.kind, ...(signal.kind === 'choice' && { key: signal.key }), nonce: advance.nonce });
  appendEvent(p, r.state.task, 'work_issued', { phase: r.state.phase });
  return ok(card(p, r.state));
}

export function taskInit(p: Project, a: { title: string; id: string | null; worktree: boolean }): Out {
  const sig = readSignal(p);
  if (sig === null || sig.kind !== 'advance' || CONTINUE_ARGS.has(sig.arg.trim())) {
    return refuse('starting a task needs the developer to run /w-task <issue-ref | title> first');
  }
  const prev = activeState(p);
  if (prev !== null && prev.status !== 'complete') {
    return refuse(`task ${prev.task} is still in progress (phase ${prev.phase}); finish it or run /w-reset`);
  }
  const task = taskSlug(a.title, a.id);
  if (readState(p, task) !== null) return refuse(`task folder ${task} already exists; pick another title or run /w-reset ${task}`);

  let worktree: string | null = null;
  if (a.worktree) {
    const branch = `feat/${task}`;
    const dir = resolve(p.root, '..', `${p.root.split('/').pop() ?? 'repo'}-wt`, task);
    const r = git(p.root, ['worktree', 'add', '-b', branch, dir]);
    if (r.code !== 0) return err(`git worktree add failed: ${r.stderr.trim()}`);
    worktree = dir;
  }

  const now = new Date().toISOString();
  const state = initialState({ task, title: a.title, ref: sig.arg.trim(), issue_id: a.id, now });
  mkdirSync(taskDir(p, task), { recursive: true });
  clearSignal(p);
  setCurrentTask(p, task);
  save(p, state, 'task_init', { ref: sig.arg.trim(), nonce: sig.nonce, worktree });
  appendEvent(p, task, 'work_issued', { phase: 'intake' });
  return ok(card(p, state, worktree !== null ? { worktree, note: 'Continue the task inside the worktree directory.' } : {}));
}

export function done(p: Project, phaseArg: string | null): Out {
  const s = activeState(p);
  if (s === null) return err('no active task');
  if (s.status !== 'working') {
    return refuse(`phase ${s.phase} is ${s.status} — the developer must act first`, { card: card(p, s) });
  }
  if (phaseArg !== null && phaseArg !== s.phase) return refuse(`current phase is ${s.phase}, not ${phaseArg}`);

  const missing = PHASE_DEFS[s.phase].outputs.filter((f) => !existsSync(join(taskDir(p, s.task), f)));
  if (missing.length > 0) return refuse(`missing artefacts in ${rel(p, taskDir(p, s.task))}: ${missing.join(', ')}`);

  let r: EvalResult;
  try {
    r = evaluatePhase(p, s);
  } catch (e) {
    return err(`evaluating ${s.phase} failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  const patched: WorkflowState = { ...s, ...(r.patch ?? {}) };
  const ctx = machineContext(p);
  const nextState = applyEvaluation(patched, r.evaluation, ctx);
  save(p, nextState, 'evaluated', { evaluated_phase: s.phase, evaluation: r.evaluation.kind, ...(r.details !== undefined && { details: r.details }) });

  if (r.evaluation.kind === 'retry') {
    return ok(card(p, nextState, { retry: true, reason: r.evaluation.reason }));
  }
  if (nextState.status === 'working') appendEvent(p, nextState.task, 'work_issued', { phase: nextState.phase });
  if (nextState.status === 'complete') return ok(card(p, nextState, { finalize: finalize(p, nextState) }));
  return ok(card(p, nextState));
}

/** Commit the task record into the PR branch (ff-only push). Never forces. */
export function finalize(p: Project, s: WorkflowState): Record<string, unknown> {
  const dir = taskDir(p, s.task);
  if (isIgnored(p.root, rel(p, dir))) return { committed: false, reason: 'state_root is gitignored — nothing to commit' };
  const add = git(p.root, ['add', '--', rel(p, dir)]);
  if (add.code !== 0) return { committed: false, reason: add.stderr.trim() };
  const staged = git(p.root, ['diff', '--cached', '--quiet']);
  if (staged.code === 0) return { committed: false, reason: 'task record already committed' };
  const commit = git(p.root, ['commit', '-m', `chore(${s.task}): finalize workflow state`, '--', rel(p, dir)]);
  if (commit.code !== 0) return { committed: false, reason: commit.stderr.trim() };
  const branch = currentBranch(p.root);
  const main = p.config.repos.find((r) => r.path === '.');
  if (branch === null || main === undefined) return { committed: true, pushed: false, reason: 'detached HEAD or no main repo' };
  const push = git(p.root, ['push', main.remote, `HEAD:${branch}`], 120_000);
  if (push.code === 0) return { committed: true, pushed: true, branch };
  return { committed: true, pushed: false, reason: push.stderr.trim(), manual: `git push ${main.remote} HEAD:${branch}` };
}

const FLAG_KEYS = ['has_ui', 'figma_url', 'codegraph', 'module'] as const;

export function flagSet(p: Project, key: string, value: string): Out {
  const s = activeState(p);
  if (s === null) return err('no active task');
  if (!(FLAG_KEYS as readonly string[]).includes(key)) return err(`unknown flag ${key}; one of ${FLAG_KEYS.join(', ')}`);
  if (s.status === 'complete') return refuse('task is complete');
  const flags = { ...s.flags };
  if (key === 'has_ui') {
    if (!['true', 'false', 'unknown'].includes(value)) return err('has_ui is true | false | unknown');
    flags.has_ui = value === 'unknown' ? 'unknown' : value === 'true';
  } else if (key === 'figma_url') {
    flags.figma_url = value === '' || value === 'null' ? null : value;
  } else if (key === 'module') {
    flags.module = value === '' || value === 'null' ? null : value;
  } else {
    flags.codegraph = value === '' || value === 'null' ? null : value;
  }
  const next: WorkflowState = { ...s, flags, updated_at: new Date().toISOString() };
  save(p, next, 'flag_set', { key, value });
  return ok({ flags });
}

export function prAdd(p: Project, a: { repo: string; url: string; target: string | null }): Out {
  const s = activeState(p);
  if (s === null) return err('no active task');
  if (s.phase !== 'pr' || s.status !== 'working') return refuse('PRs are recorded only during the pr phase');
  const repo = p.config.repos.find((r) => r.path === a.repo);
  if (repo === undefined) return err(`repo ${a.repo} is not in workflow.yaml repos[]`);
  if (!/^https?:\/\//.test(a.url)) return err('url must be an http(s) URL');
  const entry = { repo: a.repo, url: a.url, target: a.target ?? repo.default_branch };
  const next: WorkflowState = { ...s, prs: [...s.prs.filter((x) => x.repo !== a.repo), entry], updated_at: new Date().toISOString() };
  save(p, next, 'pr_added', entry);
  return ok({ prs: next.prs });
}

export function blockTask(p: Project, reason: string): Out {
  const s = activeState(p);
  if (s === null) return err('no active task');
  if (s.status !== 'working') return refuse(`cannot block while ${s.status}`);
  const next = block(s, reason, machineContext(p));
  save(p, next, 'blocked', { reason });
  return ok(card(p, next));
}

/** Human-only (/w-reset): rewind, or abandon the active task. */
export function reset(p: Project, a: { to: string | null; abandon: boolean }): Out {
  const sig = readSignal(p);
  if (sig === null || sig.kind !== 'reset') return refuse('reset needs the developer to run /w-reset');
  const s = activeState(p);
  if (s === null) return err('no active task');
  clearSignal(p);
  if (a.abandon) {
    appendEvent(p, s.task, 'abandoned', { nonce: sig.nonce });
    setCurrentTask(p, null);
    return ok({ abandoned: s.task, note: `Task folder ${rel(p, taskDir(p, s.task))} kept for reference.` });
  }
  const to = PhaseIdSchema.safeParse(a.to ?? sig.arg.trim().split(/\s+/)[0] ?? '');
  if (!to.success) return err(`--to must be one of: ${PHASES.join(', ')}`);
  const next = resetTo(s, to.data, machineContext(p));
  save(p, next, 'reset', { to: to.data, nonce: sig.nonce });
  return ok(card(p, next));
}

export function statusCmd(p: Project): Out {
  const s = activeState(p);
  if (s === null) return ok({ active: null, config_version: p.configVersion, config_notes: p.configNotes });
  return ok({ ...card(p, s), notes: s.notes, prs: s.prs, history_tail: s.history.slice(-8), config_notes: p.configNotes });
}

export function report(p: Project, task: string | null): Out {
  const t = task ?? currentTask(p);
  if (t === null) return err('no task given and no active task');
  const s = readState(p, t);
  if (s === null) return err(`unknown task ${t}`);
  const phases: Record<string, { entered: number; retries: number; seconds: number; outcome: string }> = {};
  let open: { phase: string; at: number } | null = null;
  for (const h of s.history) {
    const at = Date.parse(h.at);
    const row = (phases[h.phase] ??= { entered: 0, retries: 0, seconds: 0, outcome: '' });
    if (h.outcome === 'entered') {
      row.entered++;
      open = { phase: h.phase, at };
    } else if (h.outcome === 'retry') {
      row.retries++;
    } else if (open !== null && open.phase === h.phase && ['done', 'redirected', 'reset'].includes(h.outcome)) {
      row.seconds += Math.round((at - open.at) / 1000);
      open = null;
    }
    if (h.outcome !== 'entered') row.outcome = h.outcome;
  }
  const events = readEvents(p, t);
  return ok({
    task: t,
    status: s.status,
    phase: s.phase,
    started_at: s.started_at,
    updated_at: s.updated_at,
    phases,
    human_signals: events.filter((e) => e.type === 'human_signal').length,
    evaluations: events.filter((e) => e.type === 'evaluated').length,
    notes: s.notes,
    prs: s.prs,
  });
}

export function gate(p: Project, which: string): Out {
  if (which === 'docs') {
    const r = runDocGate(p);
    if (r === null) return ok({ gate: 'docs', skipped: 'no docs manifest or docs_root configured' });
    return { code: r.pass ? 0 : 2, body: { gate: 'docs', ...r } };
  }
  if (which === 'checks') {
    const checks = runChecks(p);
    const pass = checks.every((c) => c.code === 0);
    return { code: pass ? 0 : 2, body: { gate: 'checks', pass, checks } };
  }
  return err(`unknown gate ${which}; one of: docs, checks`);
}

export function lock(p: Project, a: { op: string; resource: string; owner: string | null; ttl: number }): Out {
  const dir = lockDir(p.root, p.stateRoot);
  const owner = a.owner ?? currentTask(p) ?? `pid-${process.pid}`;
  if (a.op === 'acquire') {
    const r = acquire(dir, a.resource, owner, a.ttl);
    const t = currentTask(p);
    if (t !== null) appendEvent(p, t, 'lock', { op: 'acquire', resource: a.resource, acquired: r.acquired });
    return { code: r.acquired ? 0 : 2, body: { ...r } };
  }
  if (a.op === 'release') return ok({ ...release(dir, a.resource, owner) });
  if (a.op === 'status') return ok({ resource: a.resource, holder: lockStatus(dir, a.resource) });
  return err('lock op is acquire | release | status');
}

/**
 * Doc paths under the field names the v3 helper skills already use, resolved from
 * docs.yaml when present (else the legacy workflow.yaml fields). One interface for all.
 */
export function docsFields(p: Project): Record<string, unknown> {
  if (p.docs !== null) {
    const paths = resolveDocPaths(p.docs);
    const adrIsFile = paths.adr.endsWith('.md');
    return {
      source: 'docs.yaml',
      docs_root: paths.root,
      module_docs_root: paths.modules,
      feature_records_subdir: p.docs.module_files.features,
      api_docs_filename: p.docs.module_files.api,
      module_readme_filename: p.docs.module_files.readme,
      module_data_filename: p.docs.module_files.data,
      workflow_links_filename: null,
      db_docs_root: paths.database,
      db_module_doc: `{module_dir}/${p.docs.module_files.data}`,
      diagrams_root: paths.diagrams,
      master_erd_path: paths.master_erd,
      oq_docs_path: paths.oq,
      adr_docs_path: paths.adr,
      adr_layout: adrIsFile ? 'table' : 'file-per-decision',
      architecture_path: paths.architecture,
      modules: p.docs.modules.map((m) => ({ id: m.id, name: m.name, repo: m.repo, code: m.code, dir: moduleDocDir(p.docs as NonNullable<typeof p.docs>, m) })),
    };
  }
  const w = p.config.workflow as Record<string, unknown>;
  const pick = (k: string): unknown => (typeof w[k] === 'string' ? w[k] : null);
  return {
    source: p.docsRoot === null ? 'none' : 'workflow.yaml (legacy v3 fields)',
    docs_root: p.docsRoot,
    module_docs_root: pick('module_docs_root'),
    feature_records_subdir: pick('feature_records_subdir'),
    api_docs_filename: pick('api_docs_filename'),
    workflow_links_filename: pick('workflow_links_filename'),
    db_docs_root: pick('db_docs_root'),
    db_module_doc: pick('db_docs_root') === null ? null : '{db_docs_root}/{NN}-{module}.md',
    diagrams_root: pick('diagrams_root'),
    master_erd_path: pick('master_erd_path'),
    oq_docs_path: pick('oq_docs_path'),
    adr_docs_path: pick('adr_docs_path'),
    adr_layout: 'table',
    modules: [],
  };
}

export function configCmd(p: Project): Out {
  return ok({
    root: p.root,
    config_version: p.configVersion,
    notes: p.configNotes,
    state_root: rel(p, p.stateRoot),
    docs_manifest: p.docsManifestPath === null ? null : rel(p, p.docsManifestPath),
    docs: docsFields(p),
    issue_tracker: p.config.issue_tracker,
    repos: p.config.repos.map((r) => ({ ...r, branch: currentBranch(repoDir(p.root, r)) })),
    project: p.config.project,
    verify: p.config.verify,
    enforce: p.config.enforce,
    pr: p.config.pr,
  });
}
