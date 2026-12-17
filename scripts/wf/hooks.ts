import { randomBytes } from 'node:crypto';
import { basename, isAbsolute, resolve } from 'node:path';
import { isUnder, normalizeRelPath } from './glob.ts';
import { card } from './engine.ts';
import {
  appendEvent,
  clearSignal,
  currentTask,
  loadProject,
  readEvents,
  readState,
  rel,
  taskDir,
  writeSignal,
  type Project,
} from './io.ts';
import { PHASE_DEFS, type WorkflowState } from './machine.ts';

// Hook handlers. Each returns the JSON to print on stdout (or null for "no
// opinion"). They never throw for a project without a workflow config.

export interface HookInput {
  session_id?: string;
  cwd?: string;
  prompt?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  source?: string;
  stop_hook_active?: boolean;
}

type HookOutput = Record<string, unknown> | null;

function project(input: HookInput): Project | null {
  try {
    return loadProject(input.cwd ?? process.cwd());
  } catch {
    return null;
  }
}

function active(p: Project): WorkflowState | null {
  const t = currentTask(p);
  if (t === null) return null;
  try {
    const s = readState(p, t);
    return s !== null && s.status !== 'complete' ? s : null;
  } catch {
    return null;
  }
}

// ── UserPromptSubmit: the only writer of the human signal ─────────────────────

const W_TASK = /^\s*\/(?:[\w.-]+:)?w-task(?:\s+([\s\S]*))?$/;
const W_RESET = /^\s*\/(?:[\w.-]+:)?w-reset(?:\s+([\s\S]*))?$/;

export function onUserPromptSubmit(input: HookInput): HookOutput {
  const p = project(input);
  if (p === null) return null;
  clearSignal(p); // a signal lives for one human turn only
  const prompt = input.prompt ?? '';
  const m = W_TASK.exec(prompt) ?? W_RESET.exec(prompt);
  if (m === null) return null;
  const kind = W_TASK.test(prompt) ? 'advance' : 'reset';
  const signal = {
    kind,
    arg: (m[1] ?? '').trim(),
    nonce: randomBytes(12).toString('hex'),
    issued_at: new Date().toISOString(),
    session_id: input.session_id ?? null,
  } as const;
  writeSignal(p, signal);
  const t = currentTask(p);
  if (t !== null) appendEvent(p, t, 'signal_issued', { kind, arg: signal.arg, nonce: signal.nonce });
  return null;
}

// ── PreToolUse: enforcement ───────────────────────────────────────────────────

function deny(reason: string): HookOutput {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `[w-task] ${reason}`,
    },
  };
}

const PROTECTED_FILES = new Set(['state.yaml', 'events.jsonl', '.signal.json', 'current']);
const FORCE_PUSH =
  /\bgit\b[^;&|\n]*\bpush\b[^;&|\n]*(?:\s--force(?:-with-lease|-if-includes)?\b|\s-[a-zA-Z]*f[a-zA-Z]*(?=\s|$)|\s--mirror\b|\s\+[^\s]+)/;
const STATE_WRITE = /(?:>|\btee\b|\bsed\s+-i|\bperl\s+-[a-z]*i|\bmv\b|\bcp\b|\brm\b|\btruncate\b|\bdd\b|\bpython3?\b|\bruby\b|\bnode\s+-e\b)/;
const NAV_TOOL = /^mcp__[^_].*__(?:navigate_page|new_page|browser_navigate|navigate|goto|open_url|browser_tabs)$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1', '0.0.0.0']);

function editTarget(input: HookInput): string | null {
  const ti = input.tool_input ?? {};
  for (const k of ['file_path', 'notebook_path', 'path']) {
    const v = ti[k];
    if (typeof v === 'string' && v !== '') return v;
  }
  return null;
}

function isLocalUrl(raw: string): boolean {
  if (raw === 'about:blank') return true;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    return LOCAL_HOSTS.has(u.hostname) || u.hostname.endsWith('.localhost');
  } catch {
    return false;
  }
}

export function onPreToolUse(input: HookInput): HookOutput {
  const p = project(input);
  if (p === null) return null;
  const tool = input.tool_name ?? '';
  const ti = input.tool_input ?? {};
  const enforce = p.config.enforce;
  const stateRel = normalizeRelPath(rel(p, p.stateRoot));

  // 1. Engine-owned files: only wf writes them.
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const target = editTarget(input);
    if (target !== null) {
      const abs = isAbsolute(target) ? target : resolve(p.root, target);
      if (isUnder(rel(p, abs), stateRel) && PROTECTED_FILES.has(basename(abs))) {
        return deny(`${basename(abs)} is written only by the wf engine. Use wf commands (wf done, wf flag set, …).`);
      }
    }
  }
  if (tool === 'Bash') {
    const cmd = typeof ti['command'] === 'string' ? ti['command'] : '';
    if (cmd.includes('.signal.json')) return deny('the human signal file is written only by the UserPromptSubmit hook.');
    if (/(?<![\w.-])state\.yaml\b/.test(cmd) && STATE_WRITE.test(cmd)) {
      return deny('state.yaml is written only by the wf engine. Read it with cat, change it with wf commands.');
    }
    if (enforce.block_force_push && FORCE_PUSH.test(cmd)) {
      return deny('force-push and history rewrites are not allowed in the workflow. Merge, then push fast-forward.');
    }
  }

  const s = active(p);
  if (s === null) return null;

  // 2. Browser: localhost only while a task is active.
  if (enforce.localhost_only && NAV_TOOL.test(tool)) {
    const url = ti['url'];
    if (typeof url === 'string' && url !== '' && !isLocalUrl(url)) {
      return deny(`browser navigation is limited to localhost during a task (got ${url}).`);
    }
  }

  // 3. No code before the plan and impact are approved.
  if (enforce.code_edit_lock && !PHASE_DEFS[s.phase].codeEdits && ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const target = editTarget(input);
    if (target !== null) {
      const r = rel(p, isAbsolute(target) ? target : resolve(p.root, target));
      const allowed =
        isUnder(r, rel(p, taskDir(p, s.task))) ||
        (p.docsRoot !== null && isUnder(r, p.docsRoot)) ||
        isUnder(r, '.claude') ||
        r.startsWith('..');
      if (!allowed) {
        return deny(
          `phase "${s.phase}" allows no code edits — write artefacts in ${rel(p, taskDir(p, s.task))}/. Code starts after the impact gate is approved.`,
        );
      }
    }
  }
  return null;
}

// ── SessionStart: inject the current card ─────────────────────────────────────

export function onSessionStart(input: HookInput, wfPath: string): HookOutput {
  const p = project(input);
  if (p === null) return null;
  const lines = [`[w-task] wf CLI: node "${wfPath}" <command>  (state.yaml is written only by wf; advance only when the developer runs /w-task)`];
  const s = active(p);
  if (s !== null) {
    const c = card(p, s);
    lines.push(`[w-task] Active task ${s.task} — "${s.title}" — phase ${s.phase} (${PHASE_DEFS[s.phase].title}), status ${s.status}.`);
    if (typeof c['message'] === 'string') lines.push(c['message']);
    if (typeof c['next_step'] === 'string') lines.push(`Next: ${c['next_step']}`);
  }
  for (const n of p.configNotes) lines.push(`[w-task] ${n}`);
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: lines.join('\n') } };
}

// ── Stop: nudge once if a phase was left half-done ────────────────────────────

export function onStop(input: HookInput): HookOutput {
  if (input.stop_hook_active === true) return null;
  const p = project(input);
  if (p === null || !p.config.enforce.stop_nudge) return null;
  const s = active(p);
  if (s === null || s.status !== 'working') return null;
  const events = readEvents(p, s.task);
  const lastIssued = events.map((e, i) => ({ e, i })).filter(({ e }) => e.type === 'work_issued' && e['phase'] === s.phase).pop();
  if (lastIssued === undefined) return null;
  const after = events.slice(lastIssued.i + 1);
  if (after.some((e) => e.type === 'evaluated' || e.type === 'stop_nudge' || e.type === 'blocked')) return null;
  appendEvent(p, s.task, 'stop_nudge', { phase: s.phase });
  return {
    decision: 'block',
    reason: `[w-task] Phase "${s.phase}" is in progress. Finish it and run \`wf done ${s.phase}\`, or run \`wf block --reason "<what you need>"\` if you need the developer. (This reminder fires once per phase.)`,
  };
}
