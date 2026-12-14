import { join } from 'node:path';
import { z } from 'zod';
import { AcceptanceResultSchema, BrowserResultSchema, UiResultSchema, openSevere } from './artefacts.ts';
import { mainRepo } from './config.ts';
import { evaluateDocGate, type ChangedFiles, type DocGateResult } from './docs-manifest.ts';
import { isUnder, normalizeRelPath } from './glob.ts';
import {
  changedOnBranch,
  countRange,
  currentBranch,
  dirtyPaths,
  git,
  remoteRef,
  repoDir,
  runShell,
  unmergedPaths,
} from './git.ts';
import { fileExists, readText, rel, taskDir, type Project } from './io.ts';
import type { Evaluation, WorkflowState } from './machine.ts';
import { detectUi, intakeGateMessage, tail } from './text.ts';

// Evaluators turn a phase's artefacts + repo state into an Evaluation. They may
// return a state patch (flags, loop counters) that the engine applies before the
// transition. They never decide based on the model's prose.

export interface EvalResult {
  evaluation: Evaluation;
  patch?: Partial<Pick<WorkflowState, 'flags' | 'loop'>>;
  details?: Record<string, unknown>;
}

function readJson<T>(p: Project, task: string, file: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): T | string {
  const path = join(taskDir(p, task), file);
  if (!fileExists(path)) return `${file} is missing`;
  try {
    return schema.parse(JSON.parse(readText(path)));
  } catch (err) {
    const msg = err instanceof z.ZodError ? err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : String(err);
    return `${file} is invalid — ${msg}`;
  }
}

// ── Repo checks ───────────────────────────────────────────────────────────────

/** Uncommitted files in any repo, ignoring the workflow state folder. */
export function dirtyFiles(p: Project): string[] {
  const stateRel = normalizeRelPath(rel(p, p.stateRoot));
  const out: string[] = [];
  for (const repo of p.config.repos) {
    const dir = repoDir(p.root, repo);
    for (const f of dirtyPaths(dir)) {
      const full = repo.path === '.' ? f : `${repo.path}/${f}`;
      if (isUnder(full, stateRel)) continue;
      // A submodule pointer shows as dirty in the superproject; it is committed with the superproject.
      if (repo.path === '.' && p.config.repos.some((r) => r.path !== '.' && normalizeRelPath(r.path) === normalizeRelPath(f))) continue;
      out.push(full);
    }
  }
  return out;
}

export function branchChanges(p: Project): ChangedFiles {
  const stateRel = normalizeRelPath(rel(p, p.stateRoot));
  const changed: ChangedFiles = {};
  for (const repo of p.config.repos) {
    const files = changedOnBranch(repoDir(p.root, repo), repo);
    changed[repo.path] = repo.path === '.' ? files.filter((f) => !isUnder(f, stateRel)) : files;
  }
  return changed;
}

export function runDocGate(p: Project): DocGateResult | null {
  const changed = branchChanges(p);
  if (p.docs !== null) return evaluateDocGate(p.docs, changed);
  if (p.docsRoot === null) return null;
  // Legacy (no docs.yaml): any code change requires some change under docs_root.
  const docsRoot = p.docsRoot;
  const all = Object.entries(changed).flatMap(([r, fs]) => fs.map((f) => (r === '.' ? f : `${r}/${f}`)));
  const code = all.filter((f) => !isUnder(f, docsRoot));
  const docs = all.filter((f) => isUnder(f, docsRoot));
  const pass = code.length === 0 || docs.length > 0;
  return {
    pass,
    touched_modules: [],
    violations: pass
      ? []
      : [{ rule: 'module_docs_follow_code', message: `code changed but nothing under ${docsRoot}/`, required: `${docsRoot}/`, triggered_by: code.slice(0, 20) }],
  };
}

export interface CheckOutcome {
  name: string;
  command: string;
  code: number;
  timed_out: boolean;
  output_tail: string;
}

export function runChecks(p: Project): CheckOutcome[] {
  const proj = p.config.project;
  const timeout = p.config.verify.check_timeout_seconds * 1000;
  const out: CheckOutcome[] = [];
  for (const [name, command] of [
    ['typecheck', proj.typecheck_command],
    ['lint', proj.lint_command],
    ['test', proj.test_command],
  ] as const) {
    if (command === null) continue;
    const r = runShell(command, p.root, timeout);
    out.push({ name, command, code: r.code, timed_out: r.timedOut, output_tail: tail(`${r.stdout}\n${r.stderr}`, 40) });
  }
  return out;
}

// ── Per-phase evaluators ──────────────────────────────────────────────────────

function evalIntake(p: Project, s: WorkflowState): EvalResult {
  const text = readText(join(taskDir(p, s.task), 'intake.md'));
  const d = detectUi(text);
  const flags = {
    ...s.flags,
    has_ui: s.flags.has_ui === 'unknown' ? d.has_ui : s.flags.has_ui,
    figma_url: s.flags.figma_url ?? d.figma_url,
  };
  return {
    evaluation: { kind: 'ok', message: intakeGateMessage({ has_ui: flags.has_ui, figma_url: flags.figma_url }) },
    patch: { flags },
    details: { ui_detection: d },
  };
}

function evalUi(p: Project, s: WorkflowState): EvalResult {
  const r = readJson(p, s.task, 'ui.json', UiResultSchema);
  if (typeof r === 'string') return { evaluation: { kind: 'retry', reason: r } };
  if (r.assets_pending.length > 0) {
    return {
      evaluation: {
        kind: 'confirm_stay',
        gate_id: 'ui-assets',
        message: `Assets needed before UI can finish:\n${r.assets_pending.map((a) => `  - ${a}`).join('\n')}\nAdd them (see ui.md), then run /w-task.`,
      },
    };
  }
  if (r.parity === 'FAIL') return { evaluation: { kind: 'retry', reason: `visual parity FAIL — ${r.reason ?? 'see ui.md'}` } };
  if (r.parity === 'NOT_RUN') {
    return { evaluation: { kind: 'ok', note: `UI parity NOT RUN: ${r.reason ?? 'no reason given'}` } };
  }
  return { evaluation: { kind: 'ok' } };
}

function evalTdd(p: Project, s: WorkflowState): EvalResult {
  const checks = runChecks(p);
  const loop = { ...s.loop, check_runs: s.loop.check_runs + 1 };
  if (checks.length === 0) {
    return { evaluation: { kind: 'ok', note: 'No test/typecheck/lint command configured — checks not run.' }, patch: { loop } };
  }
  const failed = checks.filter((c) => c.code !== 0);
  if (failed.length > 0) {
    const reason = failed
      .map((c) => `${c.name} failed (${c.timed_out ? 'timeout' : `exit ${c.code}`}): ${c.command}\n${c.output_tail}`)
      .join('\n\n');
    return { evaluation: { kind: 'retry', reason }, patch: { loop }, details: { checks } };
  }
  return { evaluation: { kind: 'ok' }, patch: { loop }, details: { checks } };
}

function evalBrowser(p: Project, s: WorkflowState): EvalResult {
  const r = readJson(p, s.task, 'browser.json', BrowserResultSchema);
  if (typeof r === 'string') return { evaluation: { kind: 'retry', reason: r } };
  if (r.verdict === 'contended') {
    return {
      evaluation: {
        kind: 'choice',
        gate_id: 'browser-contended',
        message: `The browser MCP is held by another session (${r.notes || 'no details'}).\n  [w] wait and retry   [s] skip browser verify (noted in the PR)\nReply with /w-task w or /w-task s.`,
        choices: {
          w: { label: 'retry browser verify', target: 'browser' },
          s: { label: 'skip browser verify', target: 'commit', note: 'Browser verify skipped by the operator (MCP contended).' },
        },
      },
    };
  }
  if (r.verdict === 'verified') return { evaluation: { kind: 'ok' } };
  return { evaluation: { kind: 'ok', note: `Browser verify ${r.verdict}: ${r.notes || 'no details'}` } };
}

function evalCommit(p: Project): EvalResult {
  const dirty = dirtyFiles(p);
  if (dirty.length > 0) {
    return { evaluation: { kind: 'retry', reason: `uncommitted changes:\n${dirty.slice(0, 30).map((f) => `  ${f}`).join('\n')}` } };
  }
  const onDefault: string[] = [];
  for (const repo of p.config.repos) {
    const dir = repoDir(p.root, repo);
    if (currentBranch(dir) !== repo.default_branch) continue;
    const ahead = countRange(dir, `${remoteRef(repo)}..HEAD`) ?? countRange(dir, `${repo.default_branch}@{upstream}..HEAD`) ?? 0;
    if (ahead > 0) onDefault.push(`${repo.path} (${repo.default_branch})`);
  }
  if (onDefault.length > 0) {
    return { evaluation: { kind: 'retry', reason: `commits are on the default branch — move them to a feature branch: ${onDefault.join(', ')}` } };
  }
  return { evaluation: { kind: 'ok' } };
}

function evalDocs(p: Project): EvalResult {
  const dirty = dirtyFiles(p);
  if (dirty.length > 0) {
    return { evaluation: { kind: 'retry', reason: `commit the doc changes first:\n${dirty.slice(0, 30).map((f) => `  ${f}`).join('\n')}` } };
  }
  const gate = runDocGate(p);
  if (gate !== null && !gate.pass) {
    return {
      evaluation: { kind: 'retry', reason: `doc gate failed:\n${gate.violations.map((v) => `  - ${v.message}`).join('\n')}` },
      details: { doc_gate: gate },
    };
  }
  return { evaluation: { kind: 'ok' }, details: { doc_gate: gate } };
}

function evalAcceptance(p: Project, s: WorkflowState): EvalResult {
  const dirty = dirtyFiles(p);
  if (dirty.length > 0) {
    return { evaluation: { kind: 'retry', reason: `commit each fix first:\n${dirty.slice(0, 30).map((f) => `  ${f}`).join('\n')}` } };
  }
  const r = readJson(p, s.task, 'acceptance.json', AcceptanceResultSchema);
  if (typeof r === 'string') return { evaluation: { kind: 'retry', reason: r } };
  const iteration = s.loop.acceptance_iteration;
  if (r.iteration !== iteration) {
    return { evaluation: { kind: 'retry', reason: `acceptance.json is for iteration ${r.iteration}; expected ${iteration} — re-run the verification` } };
  }
  const severe = openSevere(r);
  const minors = r.findings.filter((f) => f.status === 'open' && f.severity === 'minor');
  if (severe.length === 0) {
    const note = minors.length > 0 ? `Minor acceptance findings: ${minors.map((f) => `${f.id} ${f.title}`).join('; ')}` : undefined;
    const message = `Acceptance verified — ${r.requirements.length} requirements, ${iteration} iteration(s), visual ${r.visual.verdict}. Run /w-task to open the PR(s).`;
    return { evaluation: note === undefined ? { kind: 'ok', message } : { kind: 'ok', message, note } };
  }
  const list = severe.map((f) => `  - [${f.severity}] ${f.id} ${f.title}`).join('\n');
  const max = p.config.verify.max_loops;
  if (iteration < max) {
    return {
      evaluation: { kind: 'retry', reason: `iteration ${iteration}/${max}: fix, commit and re-document, then verify again (iteration ${iteration + 1}):\n${list}` },
      patch: { loop: { ...s.loop, acceptance_iteration: iteration + 1 } },
    };
  }
  if (!fileExists(join(taskDir(p, s.task), 'open-issues.md'))) {
    return { evaluation: { kind: 'retry', reason: `fix loop exhausted (${max}) — write open-issues.md, then run wf done again` } };
  }
  return {
    evaluation: {
      kind: 'choice',
      gate_id: 'acceptance-exhausted',
      message: `${severe.length} issue(s) survived ${max} fix attempts — see open-issues.md.\n  [c] open the PR with these gaps documented\n  [p] re-plan from open-issues.md\n  [f] you fix it; verification restarts at iteration 1\nReply with /w-task c, /w-task p or /w-task f.`,
      choices: {
        c: { label: 'continue with known gaps', target: 'pr', note: 'Known gaps carried to the PR: see open-issues.md.' },
        p: { label: 're-plan', target: 'questions', note: 'Re-planned from open-issues.md.' },
        f: { label: 'operator fixes', target: 'acceptance', reset_loop: true },
      },
    },
  };
}

function evalPr(p: Project, s: WorkflowState): EvalResult {
  const problems: string[] = [];
  for (const repo of p.config.repos) {
    const dir = repoDir(p.root, repo);
    const fetch = git(dir, ['fetch', repo.remote, repo.default_branch], 120_000);
    if (fetch.code !== 0) problems.push(`${repo.path}: git fetch failed — ${tail(fetch.stderr, 3)}`);
    const unmerged = unmergedPaths(dir);
    if (unmerged.length > 0) problems.push(`${repo.path}: unresolved conflicts in ${unmerged.join(', ')}`);
    const behind = countRange(dir, `HEAD..${remoteRef(repo)}`);
    if (behind !== null && behind > 0) problems.push(`${repo.path}: ${behind} commit(s) behind ${remoteRef(repo)} — merge it (no rebase)`);
  }
  if (problems.length > 0) return { evaluation: { kind: 'retry', reason: `branch sync:\n${problems.map((x) => `  - ${x}`).join('\n')}` } };

  const dirty = dirtyFiles(p);
  if (dirty.length > 0) return { evaluation: { kind: 'retry', reason: `uncommitted changes: ${dirty.slice(0, 20).join(', ')}` } };

  const gate = runDocGate(p);
  if (gate !== null && !gate.pass) {
    return { evaluation: { kind: 'goto', phase: 'docs', reason: gate.violations.map((v) => v.message).join('; ') }, details: { doc_gate: gate } };
  }

  const missing: string[] = [];
  for (const repo of p.config.repos) {
    const ahead = countRange(repoDir(p.root, repo), `${remoteRef(repo)}..HEAD`) ?? 0;
    if (ahead > 0 && !s.prs.some((x) => x.repo === repo.path)) missing.push(repo.path);
  }
  if (missing.length > 0) {
    return { evaluation: { kind: 'retry', reason: `open a PR for: ${missing.join(', ')} (submodules first), then record each with wf pr add` } };
  }
  if (s.prs.length === 0) return { evaluation: { kind: 'retry', reason: 'no repo has commits ahead of its default branch — nothing to open a PR for' } };
  return { evaluation: { kind: 'complete' } };
}

export function evaluatePhase(p: Project, s: WorkflowState): EvalResult {
  switch (s.phase) {
    case 'intake':
      return evalIntake(p, s);
    case 'context':
    case 'questions':
    case 'plan':
    case 'impact':
      return { evaluation: { kind: 'ok' } };
    case 'ui':
      return evalUi(p, s);
    case 'tdd':
      return evalTdd(p, s);
    case 'browser':
      return evalBrowser(p, s);
    case 'commit':
      return evalCommit(p);
    case 'docs':
      return evalDocs(p);
    case 'acceptance':
      return evalAcceptance(p, s);
    case 'pr':
      return evalPr(p, s);
  }
}

export { mainRepo };
