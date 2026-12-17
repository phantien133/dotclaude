import { describe, it, expect } from 'vitest';
import {
  MANDATORY_CONFIRM,
  PHASES,
  PHASE_DEFS,
  WorkflowStateSchema,
  applyEvaluation,
  applySignal,
  block,
  enter,
  initialState,
  resetTo,
  type MachineContext,
  type PhaseCondition,
  type WorkflowState,
} from '../../wf/machine.ts';

function ctx(run: Partial<Record<PhaseCondition, boolean>> = {}): MachineContext {
  let t = 0;
  return {
    condition: (c) => ({ run: run[c] ?? true, reason: `${c} off` }),
    now: () => `2026-12-14T00:00:${String(t++).padStart(2, '0')}Z`,
  };
}

const start = (): WorkflowState =>
  initialState({ task: 'T-1-x', title: 'X', ref: '#1', issue_id: 'T-1', now: '2026-12-14T00:00:00Z' });

function confirm(s: WorkflowState, c: MachineContext): WorkflowState {
  const r = applySignal(s, { kind: 'confirm' }, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe('phase registry invariants', () => {
  it('mandatory confirm phases always gate on a human and cannot be skipped', () => {
    for (const id of MANDATORY_CONFIRM) {
      expect(PHASE_DEFS[id].gate).toBe('confirm');
      expect(PHASE_DEFS[id].when).toBeUndefined();
      expect(PHASE_DEFS[id].codeEdits).toBe(false);
    }
  });
  it('no phase before the plan is approved may edit code', () => {
    const firstCode = PHASES.findIndex((p) => PHASE_DEFS[p].codeEdits);
    expect(PHASES.indexOf('impact')).toBeLessThan(firstCode);
  });
  it('the last phase is pr and never conditional', () => {
    expect(PHASES[PHASES.length - 1]).toBe('pr');
    expect(PHASE_DEFS.pr.when).toBeUndefined();
  });
});

describe('transitions', () => {
  it('ok on a confirm phase waits for a human, then advances', () => {
    const c = ctx();
    let s = applyEvaluation(start(), { kind: 'ok' }, c);
    expect(s).toMatchObject({ phase: 'intake', status: 'awaiting_confirm', gate: { on_confirm: 'context' } });
    s = confirm(s, c);
    expect(s).toMatchObject({ phase: 'context', status: 'working', gate: null });
    expect(WorkflowStateSchema.parse(s)).toBeTruthy();
  });

  it('evaluating while awaiting a gate is refused (the model cannot self-advance)', () => {
    const c = ctx();
    const s = applyEvaluation(start(), { kind: 'ok' }, c);
    expect(() => applyEvaluation(s, { kind: 'ok' }, c)).toThrow(/awaiting_confirm/);
  });

  it('auto phases chain and conditional phases are skipped with a note', () => {
    const c = ctx({ has_ui: false, browser: false });
    let s = start();
    for (let i = 0; i < 5; i++) s = confirm(applyEvaluation(s, { kind: 'ok' }, c), c);
    expect(s.phase).toBe('tdd'); // ui skipped
    expect(s.notes.some((n) => n.startsWith('UI / Figma skipped'))).toBe(true);
    s = confirm(applyEvaluation(s, { kind: 'ok' }, c), c); // tdd confirm → browser skipped → commit
    expect(s).toMatchObject({ phase: 'commit', status: 'working' });
    s = applyEvaluation(s, { kind: 'ok' }, c); // commit is auto → docs
    expect(s).toMatchObject({ phase: 'docs', status: 'working' });
  });

  it('complete is only reachable from pr', () => {
    const c = ctx();
    expect(() => applyEvaluation(start(), { kind: 'complete' }, c)).toThrow(/only the pr phase/);
    const pr = enter(start(), 'pr', c);
    expect(applyEvaluation(pr, { kind: 'complete' }, c).status).toBe('complete');
  });

  it('every path to complete passes every mandatory confirm gate', () => {
    // Drive the machine with only "ok" evaluations and confirms; record confirmed gates.
    for (const flags of [{}, { has_ui: false, browser: false, docs: false, acceptance: false }]) {
      const c = ctx(flags);
      let s = start();
      let guard = 0;
      while (s.status !== 'complete' && guard++ < 50) {
        if (s.status === 'awaiting_confirm') s = confirm(s, c);
        else if (s.phase === 'pr') s = applyEvaluation(s, { kind: 'complete' }, c);
        else s = applyEvaluation(s, { kind: 'ok' }, c);
      }
      expect(s.status).toBe('complete');
      const confirmed = s.history.filter((h) => h.outcome === 'confirmed').map((h) => h.phase);
      for (const p of MANDATORY_CONFIRM) expect(confirmed).toContain(p);
    }
  });

  it('retry keeps the phase; goto re-enters an earlier phase', () => {
    const c = ctx();
    const tdd = enter(start(), 'tdd', c);
    expect(applyEvaluation(tdd, { kind: 'retry', reason: 'tests red' }, c)).toMatchObject({ phase: 'tdd', status: 'working' });
    const pr = enter(start(), 'pr', c);
    expect(applyEvaluation(pr, { kind: 'goto', phase: 'docs', reason: 'doc gate' }, c).phase).toBe('docs');
  });

  it('choices route, add notes and reset the acceptance loop', () => {
    const c = ctx();
    let s = enter(start(), 'acceptance', c);
    expect(s.loop.acceptance_iteration).toBe(1);
    s = { ...s, loop: { ...s.loop, acceptance_iteration: 3 } };
    s = applyEvaluation(
      s,
      {
        kind: 'choice',
        gate_id: 'acceptance-exhausted',
        message: 'c/p/f',
        choices: {
          c: { label: 'continue', target: 'pr', note: 'known gaps' },
          f: { label: 'you fix', target: 'acceptance', reset_loop: true },
        },
      },
      c,
    );
    expect(applySignal(s, { kind: 'confirm' }, c).ok).toBe(false);
    expect(applySignal(s, { kind: 'choice', key: 'z' }, c)).toMatchObject({ ok: false, error: 'choose one of: c / f' });
    const f = applySignal(s, { kind: 'choice', key: 'f' }, c);
    expect(f.ok && f.state).toMatchObject({ phase: 'acceptance', status: 'working', loop: { acceptance_iteration: 1 } });
    const co = applySignal(s, { kind: 'choice', key: 'c' }, c);
    expect(co.ok && co.state).toMatchObject({ phase: 'pr', notes: ['known gaps'] });
  });

  it('confirm_stay re-opens the same phase after the human acts', () => {
    const c = ctx();
    let s = enter(start(), 'ui', c);
    s = applyEvaluation(s, { kind: 'confirm_stay', gate_id: 'ui-assets', message: 'drop assets' }, c);
    s = confirm(s, c);
    expect(s).toMatchObject({ phase: 'ui', status: 'working' });
  });

  it('block / unblock and reset', () => {
    const c = ctx();
    const b = block(start(), 'OQ-3 is a blocker', c);
    expect(b.status).toBe('blocked');
    expect(applySignal(start(), { kind: 'unblock' }, c).ok).toBe(false);
    const u = applySignal(b, { kind: 'unblock' }, c);
    expect(u.ok && u.state.status).toBe('working');
    const r = resetTo(enter(start(), 'docs', c), 'plan', c);
    expect(r).toMatchObject({ phase: 'plan', status: 'working', loop: { acceptance_iteration: 0 } });
  });
});
