import { z } from 'zod';

// ── Phases (data) ─────────────────────────────────────────────────────────────

export const PHASES = [
  'intake',
  'context',
  'questions',
  'plan',
  'impact',
  'ui',
  'tdd',
  'browser',
  'commit',
  'docs',
  'acceptance',
  'pr',
] as const;
export type PhaseId = (typeof PHASES)[number];
export const PhaseIdSchema = z.enum(PHASES);

/** Gate taken after a phase's work is accepted by its evaluator. */
export type PhaseGate = 'confirm' | 'auto';
export type PhaseCondition = 'has_ui' | 'browser' | 'docs' | 'acceptance';

export interface PhaseDef {
  id: PhaseId;
  title: string;
  /** Artefacts that must exist in the task folder before `wf done`. */
  outputs: readonly string[];
  gate: PhaseGate;
  /** May the model edit files outside the task folder and docs root in this phase? */
  codeEdits: boolean;
  when?: PhaseCondition;
  confirmMessage: string;
}

export const PHASE_DEFS: Readonly<Record<PhaseId, PhaseDef>> = {
  intake: {
    id: 'intake',
    title: 'Intake',
    outputs: ['intake.md'],
    gate: 'confirm',
    codeEdits: false,
    confirmMessage: 'Confirm the intake (title, UI scope, design URL), correct anything in chat, then run /w-task.',
  },
  context: {
    id: 'context',
    title: 'Codebase context',
    outputs: ['context.md'],
    gate: 'confirm',
    codeEdits: false,
    confirmMessage: 'Context loaded — review context.md, then run /w-task to start planning.',
  },
  questions: {
    id: 'questions',
    title: 'Clarifying questions',
    outputs: ['questions.md'],
    gate: 'confirm',
    codeEdits: false,
    confirmMessage: 'Answer the questions in questions.md, then run /w-task.',
  },
  plan: {
    id: 'plan',
    title: 'Plan',
    outputs: ['plan.md'],
    gate: 'confirm',
    codeEdits: false,
    confirmMessage: 'Review plan.md. Approve by running /w-task — no code is written before this gate.',
  },
  impact: {
    id: 'impact',
    title: 'Impact & design',
    outputs: ['impact.md'],
    gate: 'confirm',
    codeEdits: false,
    confirmMessage: 'Review impact.md (and any new ADR), then run /w-task to start implementation.',
  },
  ui: {
    id: 'ui',
    title: 'UI / Figma',
    outputs: ['ui.json'],
    gate: 'confirm',
    codeEdits: true,
    when: 'has_ui',
    confirmMessage: 'UI implemented and parity checked — review, then run /w-task to start TDD.',
  },
  tdd: {
    id: 'tdd',
    title: 'TDD',
    outputs: ['tests.md', 'verify.md'],
    gate: 'confirm',
    codeEdits: true,
    confirmMessage: 'GREEN — typecheck, lint and tests passed when wf ran them. Review verify.md and the diff, then run /w-task.',
  },
  browser: {
    id: 'browser',
    title: 'Browser verify',
    outputs: ['browser.json'],
    gate: 'confirm',
    codeEdits: true,
    when: 'browser',
    confirmMessage: 'Review the browser verification (verify.md + screenshots), then run /w-task to commit.',
  },
  commit: {
    id: 'commit',
    title: 'Commit implementation',
    outputs: [],
    gate: 'auto',
    codeEdits: true,
    confirmMessage: '',
  },
  docs: {
    id: 'docs',
    title: 'Persist docs',
    outputs: [],
    gate: 'confirm',
    codeEdits: true,
    when: 'docs',
    confirmMessage: 'Docs persisted and the doc gate passed — review, then run /w-task.',
  },
  acceptance: {
    id: 'acceptance',
    title: 'Acceptance verify',
    outputs: ['acceptance.json', 'acceptance.md'],
    gate: 'confirm',
    codeEdits: true,
    when: 'acceptance',
    confirmMessage: 'Acceptance verified — run /w-task to open the PR(s).',
  },
  pr: {
    id: 'pr',
    title: 'Pull requests',
    outputs: [],
    gate: 'auto',
    codeEdits: true,
    confirmMessage: '',
  },
};

/** Phases whose confirm gate can never be skipped: no code before a human approved them. */
export const MANDATORY_CONFIRM: readonly PhaseId[] = ['intake', 'context', 'questions', 'plan', 'impact'];

export function nextPhase(id: PhaseId): PhaseId | 'complete' {
  const i = PHASES.indexOf(id);
  return PHASES[i + 1] ?? 'complete';
}

// ── State ─────────────────────────────────────────────────────────────────────

export const STATUSES = ['working', 'awaiting_confirm', 'awaiting_choice', 'blocked', 'complete'] as const;
export type Status = (typeof STATUSES)[number];

const ChoiceSchema = z
  .object({
    label: z.string(),
    target: PhaseIdSchema,
    note: z.string().optional(),
    reset_loop: z.boolean().optional(),
  })
  .strict();
export type Choice = z.infer<typeof ChoiceSchema>;

const GateSchema = z
  .object({
    id: z.string(),
    type: z.enum(['confirm', 'choice']),
    message: z.string(),
    on_confirm: PhaseIdSchema.optional(),
    choices: z.record(z.string(), ChoiceSchema).optional(),
  })
  .strict();
export type Gate = z.infer<typeof GateSchema>;

const HistorySchema = z
  .object({
    phase: PhaseIdSchema,
    outcome: z.string(),
    at: z.string(),
    detail: z.string().optional(),
  })
  .strict();

export const WorkflowStateSchema = z
  .object({
    version: z.literal(4),
    task: z.string().min(1),
    title: z.string().min(1),
    ref: z.string().nullable(),
    issue_id: z.string().nullable(),
    phase: PhaseIdSchema,
    status: z.enum(STATUSES),
    gate: GateSchema.nullable(),
    flags: z
      .object({
        has_ui: z.union([z.boolean(), z.literal('unknown')]),
        figma_url: z.string().nullable(),
        codegraph: z.string().nullable(),
        module: z.string().nullable().default(null),
      })
      .strict(),
    loop: z.object({ acceptance_iteration: z.number().int().min(0), check_runs: z.number().int().min(0) }).strict(),
    notes: z.array(z.string()),
    history: z.array(HistorySchema),
    prs: z.array(z.object({ repo: z.string(), url: z.string(), target: z.string() }).strict()),
    started_at: z.string(),
    updated_at: z.string(),
  })
  .strict();
export type WorkflowState = z.infer<typeof WorkflowStateSchema>;

export interface MachineContext {
  /** Evaluate a phase condition; `run: false` skips the phase with `reason`. */
  condition(c: PhaseCondition, state: WorkflowState): { run: boolean; reason: string };
  now(): string;
}

export function initialState(p: {
  task: string;
  title: string;
  ref: string | null;
  issue_id: string | null;
  now: string;
}): WorkflowState {
  return {
    version: 4,
    task: p.task,
    title: p.title,
    ref: p.ref,
    issue_id: p.issue_id,
    phase: 'intake',
    status: 'working',
    gate: null,
    flags: { has_ui: 'unknown', figma_url: null, codegraph: null, module: null },
    loop: { acceptance_iteration: 0, check_runs: 0 },
    notes: [],
    history: [{ phase: 'intake', outcome: 'entered', at: p.now }],
    prs: [],
    started_at: p.now,
    updated_at: p.now,
  };
}

// ── Transitions (pure) ────────────────────────────────────────────────────────

export type Evaluation =
  | { kind: 'ok'; message?: string; note?: string }
  | { kind: 'retry'; reason: string }
  | { kind: 'confirm_stay'; gate_id: string; message: string }
  | { kind: 'choice'; gate_id: string; message: string; choices: Record<string, Choice> }
  | { kind: 'goto'; phase: PhaseId; reason: string }
  | { kind: 'complete' };

function stamp(s: WorkflowState, ctx: MachineContext, phase: PhaseId, outcome: string, detail?: string): WorkflowState {
  const at = ctx.now();
  const entry = detail === undefined ? { phase, outcome, at } : { phase, outcome, at, detail };
  return { ...s, history: [...s.history, entry], updated_at: at };
}

/** Enter `target`, skipping phases whose condition is false. */
export function enter(state: WorkflowState, target: PhaseId | 'complete', ctx: MachineContext): WorkflowState {
  let s = state;
  let t: PhaseId | 'complete' = target;
  while (t !== 'complete') {
    const def = PHASE_DEFS[t];
    if (def.when === undefined) break;
    const c = ctx.condition(def.when, s);
    if (c.run) break;
    s = stamp(s, ctx, t, 'skipped', c.reason);
    s = { ...s, notes: [...s.notes, `${def.title} skipped: ${c.reason}`] };
    t = nextPhase(t);
  }
  if (t === 'complete') {
    // Only the pr phase may complete a task; reaching the end otherwise is a bug.
    throw new Error('enter(): ran past the last phase — tasks complete only from the pr phase');
  }
  s = { ...s, phase: t, status: 'working', gate: null };
  if (t === 'acceptance' && s.loop.acceptance_iteration === 0) {
    s = { ...s, loop: { ...s.loop, acceptance_iteration: 1 } };
  }
  return stamp(s, ctx, t, 'entered');
}

export function applyEvaluation(state: WorkflowState, ev: Evaluation, ctx: MachineContext): WorkflowState {
  if (state.status !== 'working') {
    throw new Error(`cannot evaluate phase ${state.phase} while status is ${state.status}`);
  }
  const def = PHASE_DEFS[state.phase];
  switch (ev.kind) {
    case 'ok': {
      let s = stamp(state, ctx, state.phase, 'done');
      if (ev.note !== undefined) s = { ...s, notes: [...s.notes, ev.note] };
      const next = nextPhase(state.phase);
      if (next === 'complete') {
        throw new Error('the pr phase completes with { kind: "complete" }, not "ok"');
      }
      if (def.gate === 'confirm') {
        return {
          ...s,
          status: 'awaiting_confirm',
          gate: { id: state.phase, type: 'confirm', message: ev.message ?? def.confirmMessage, on_confirm: next },
        };
      }
      return enter(s, next, ctx);
    }
    case 'retry':
      return stamp(state, ctx, state.phase, 'retry', ev.reason);
    case 'confirm_stay':
      return {
        ...stamp(state, ctx, state.phase, 'held', ev.message),
        status: 'awaiting_confirm',
        gate: { id: ev.gate_id, type: 'confirm', message: ev.message, on_confirm: state.phase },
      };
    case 'choice':
      return {
        ...stamp(state, ctx, state.phase, 'choice_pending', ev.message),
        status: 'awaiting_choice',
        gate: { id: ev.gate_id, type: 'choice', message: ev.message, choices: ev.choices },
      };
    case 'goto':
      return enter(stamp(state, ctx, state.phase, 'redirected', ev.reason), ev.phase, ctx);
    case 'complete': {
      if (state.phase !== 'pr') throw new Error('only the pr phase can complete a task');
      const s = stamp(state, ctx, 'pr', 'done');
      return { ...s, status: 'complete', gate: null };
    }
  }
}

export type HumanSignal = { kind: 'confirm' } | { kind: 'choice'; key: string } | { kind: 'unblock' };

export type SignalResult = { ok: true; state: WorkflowState } | { ok: false; error: string };

/** Apply a human-issued signal. The caller must have verified the signal's provenance. */
export function applySignal(state: WorkflowState, sig: HumanSignal, ctx: MachineContext): SignalResult {
  if (sig.kind === 'confirm') {
    if (state.status !== 'awaiting_confirm' || state.gate?.on_confirm === undefined) {
      return { ok: false, error: `nothing to confirm (status ${state.status})` };
    }
    const target = state.gate.on_confirm;
    const s = stamp(state, ctx, state.phase, 'confirmed', state.gate.id);
    if (target === state.phase) return { ok: true, state: { ...s, status: 'working', gate: null } };
    return { ok: true, state: enter(s, target, ctx) };
  }
  if (sig.kind === 'choice') {
    const choice = state.status === 'awaiting_choice' ? state.gate?.choices?.[sig.key] : undefined;
    if (choice === undefined) {
      const keys = Object.keys(state.gate?.choices ?? {}).join(' / ');
      return { ok: false, error: keys === '' ? 'no choice is pending' : `choose one of: ${keys}` };
    }
    let s = stamp(state, ctx, state.phase, `chose:${sig.key}`, choice.label);
    if (choice.note !== undefined) s = { ...s, notes: [...s.notes, choice.note] };
    if (choice.reset_loop === true) s = { ...s, loop: { ...s.loop, acceptance_iteration: 0 } };
    if (choice.target === state.phase) {
      const loop = choice.reset_loop === true && state.phase === 'acceptance'
        ? { ...s.loop, acceptance_iteration: 1 }
        : s.loop;
      return { ok: true, state: { ...s, loop, status: 'working', gate: null } };
    }
    return { ok: true, state: enter(s, choice.target, ctx) };
  }
  if (state.status !== 'blocked') return { ok: false, error: 'task is not blocked' };
  return { ok: true, state: { ...stamp(state, ctx, state.phase, 'unblocked'), status: 'working', gate: null } };
}

export function block(state: WorkflowState, reason: string, ctx: MachineContext): WorkflowState {
  return {
    ...stamp(state, ctx, state.phase, 'blocked', reason),
    status: 'blocked',
    gate: { id: 'blocked', type: 'confirm', message: `Blocked: ${reason}. Resolve it, then run /w-task.` },
  };
}

/** Human-only: move a task back to an earlier phase (/w-reset). */
export function resetTo(state: WorkflowState, phase: PhaseId, ctx: MachineContext): WorkflowState {
  const s = stamp(state, ctx, state.phase, 'reset', `to ${phase}`);
  return enter({ ...s, loop: { acceptance_iteration: 0, check_runs: 0 } }, phase, ctx);
}
