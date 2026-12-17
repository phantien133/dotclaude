import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as engine from '../../wf/engine.ts';
import { onPreToolUse, onSessionStart, onStop, onUserPromptSubmit } from '../../wf/hooks.ts';
import { loadProject, readState, type Project } from '../../wf/io.ts';
import { acquire, release, status } from '../../wf/lock.ts';

function sh(cwd: string, cmd: string, args: string[]): string {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

let tmp: string;
let root: string;

function write(rel: string, content: string): void {
  const f = join(root, rel);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, content);
}

function commitAll(msg: string): void {
  sh(root, 'git', ['add', '-A']);
  sh(root, 'git', ['commit', '-qm', msg]);
}

function project(): Project {
  const p = loadProject(root);
  if (p === null) throw new Error('no project');
  return p;
}

const human = (prompt: string): void => {
  onUserPromptSubmit({ cwd: root, prompt, session_id: 's1' });
};
const body = (o: engine.Out): Record<string, unknown> => o.body;
const taskDir = (): string => join(root, '.workflow', 'APP-12-sign-up-page-form');
const art = (file: string, content: string): void => writeFileSync(join(taskDir(), file), content);

/** Mark the current phase done, then have the developer confirm. */
function passConfirmGate(): Record<string, unknown> {
  const d = body(engine.done(project(), null));
  expect(d['action']).toBe('wait');
  human('/w-task');
  return body(engine.next(project()));
}

beforeEach(() => {
  delete process.env['CLAUDE_PROJECT_DIR'];
  tmp = mkdtempSync(join(tmpdir(), 'wf-'));
  root = join(tmp, 'app');
  sh(tmp, 'git', ['init', '-q', '--bare', 'remote.git']);
  mkdirSync(root);
  sh(root, 'git', ['init', '-q', '-b', 'main']);
  sh(root, 'git', ['config', 'user.email', 'wf@test']);
  sh(root, 'git', ['config', 'user.name', 'wf']);
  sh(root, 'git', ['remote', 'add', 'origin', join(tmp, 'remote.git')]);
  write('.gitignore', '.workflow/\n');
  write(
    '.claude/workflow.yaml',
    [
      'version: 4',
      'repos:',
      '  - { path: ".", default_branch: main, remote: origin }',
      'workflow:',
      '  state_root: .workflow',
      '  docs_manifest: docs/docs.yaml',
      'project:',
      '  test_command: "test -f .tests-pass"',
      'verify:',
      '  max_loops: 2',
      '',
    ].join('\n'),
  );
  write('docs/docs.yaml', 'version: 1\nmodules:\n  - { id: "01", name: auth, code: ["src/auth/**"] }\n');
  write('src/index.ts', 'export {};\n');
  commitAll('init');
  sh(root, 'git', ['push', '-q', 'origin', 'main']);
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('wf engine — full task with human gates', () => {
  it('runs intake → pr, refusing every self-advance', () => {
    // No task, no signal.
    expect(body(engine.next(project()))['action']).toBe('ask_ref');
    // Model cannot start a task on its own.
    expect(engine.taskInit(project(), { title: 'x', id: null, worktree: false }).code).toBe(2);

    human('/w-task #12');
    expect(body(engine.next(project()))).toMatchObject({ action: 'start', ref: '#12' });
    const init = body(engine.taskInit(project(), { title: 'Sign up page form', id: 'APP-12', worktree: false }));
    expect(init).toMatchObject({ action: 'work', phase: 'intake', task: 'APP-12-sign-up-page-form' });

    // Missing artefact → refused.
    expect(engine.done(project(), 'intake').code).toBe(2);
    art('intake.md', '# Intake\nBuild the sign up page with a form and a submit button.');
    const gate0 = body(engine.done(project(), 'intake'));
    expect(gate0).toMatchObject({ action: 'wait', gate: 'intake' });
    expect(String(gate0['message'])).toMatch(/UI changes detected/);
    expect(readState(project(), 'APP-12-sign-up-page-form')?.flags.has_ui).toBe(true);

    // The model tries to advance itself: done is refused, next without a human signal only waits.
    expect(engine.done(project(), null).code).toBe(2);
    expect(body(engine.next(project()))['action']).toBe('wait');
    // A question to /w-task is not a confirmation.
    human('/w-task what does the form need?');
    expect(body(engine.next(project()))).toMatchObject({ action: 'wait', hint: expect.stringMatching(/not an advance signal/) });

    human('/w-task continue');
    expect(body(engine.next(project()))).toMatchObject({ action: 'work', phase: 'context' });
    // The signal is single-use.
    expect(body(engine.next(project()))).toMatchObject({ action: 'work', phase: 'context', resumed: true });

    art('context.md', 'ctx');
    expect(passConfirmGate()).toMatchObject({ phase: 'questions' });
    art('questions.md', 'q');
    expect(passConfirmGate()).toMatchObject({ phase: 'plan' });

    // Code-edit lock before the plan is approved.
    const editSrc = onPreToolUse({ cwd: root, tool_name: 'Edit', tool_input: { file_path: join(root, 'src/auth/a.ts') } });
    expect(JSON.stringify(editSrc)).toMatch(/no code edits/);
    expect(onPreToolUse({ cwd: root, tool_name: 'Write', tool_input: { file_path: join(taskDir(), 'plan.md') } })).toBeNull();
    expect(onPreToolUse({ cwd: root, tool_name: 'Write', tool_input: { file_path: join(root, 'docs/modules/01-auth/README.md') } })).toBeNull();

    art('plan.md', 'plan');
    expect(passConfirmGate()).toMatchObject({ phase: 'impact' });
    art('impact.md', 'impact');
    expect(passConfirmGate()).toMatchObject({ phase: 'ui', code_edits: true });
    expect(onPreToolUse({ cwd: root, tool_name: 'Edit', tool_input: { file_path: join(root, 'src/auth/a.ts') } })).toBeNull();

    // UI: assets pending holds the phase for the human.
    art('ui.json', JSON.stringify({ assets_pending: ['logo.svg'], parity: 'NOT_RUN' }));
    expect(body(engine.done(project(), 'ui'))).toMatchObject({ action: 'wait', gate: 'ui-assets' });
    human('/w-task');
    expect(body(engine.next(project()))).toMatchObject({ action: 'work', phase: 'ui' });
    art('ui.json', JSON.stringify({ assets_pending: [], parity: 'PASS' }));
    expect(passConfirmGate()).toMatchObject({ phase: 'tdd' });

    // TDD: the engine runs the checks itself.
    art('tests.md', 't');
    art('verify.md', 'v');
    const red = body(engine.done(project(), 'tdd'));
    expect(red).toMatchObject({ action: 'work', phase: 'tdd', retry: true });
    expect(String(red['reason'])).toMatch(/test failed/);
    write('.tests-pass', '');
    // GREEN → human review; browser is skipped (no dev_server_command) → commit.
    expect(passConfirmGate()).toMatchObject({ action: 'work', phase: 'commit' });

    // Commit: dirty tree, then commits on the default branch, are both rejected.
    write('src/auth/signup.ts', 'export const signup = 1;\n');
    expect(String(body(engine.done(project(), 'commit'))['reason'])).toMatch(/uncommitted/);
    commitAll('feat(auth): sign up');
    expect(String(body(engine.done(project(), 'commit'))['reason'])).toMatch(/default branch/);
    sh(root, 'git', ['checkout', '-qb', 'feat/APP-12']);
    sh(root, 'git', ['branch', '-qf', 'main', 'origin/main']);
    expect(body(engine.done(project(), 'commit'))).toMatchObject({ action: 'work', phase: 'docs' });

    // Docs: doc gate from docs.yaml.
    expect(String(body(engine.done(project(), 'docs'))['reason'])).toMatch(/01-auth/);
    write('docs/modules/01-auth/features/sign-up.md', '# Sign up\n');
    commitAll('docs(auth): sign up');
    expect(passConfirmGate()).toMatchObject({ phase: 'acceptance', loop: { acceptance_iteration: 1 } });

    // Acceptance: bounded loop, then a human choice.
    const acc = (iteration: number): void =>
      art(
        'acceptance.json',
        JSON.stringify({
          iteration,
          requirements: [{ id: 'R1', text: 'form submits', status: 'partial' }],
          findings: [{ id: 'F1', severity: 'blocker', title: 'no validation' }],
        }),
      );
    art('acceptance.md', 'report');
    acc(1);
    expect(body(engine.done(project(), 'acceptance'))).toMatchObject({ retry: true, loop: { acceptance_iteration: 2 } });
    acc(2);
    expect(String(body(engine.done(project(), 'acceptance'))['reason'])).toMatch(/open-issues\.md/);
    art('open-issues.md', 'F1 still open');
    const choice = body(engine.done(project(), 'acceptance'));
    expect(choice).toMatchObject({ action: 'choose', choices: { c: expect.any(String), p: expect.any(String), f: expect.any(String) } });
    human('/w-task c');
    expect(body(engine.next(project()))).toMatchObject({ action: 'work', phase: 'pr' });

    // PR: every repo with commits needs a recorded PR.
    expect(String(body(engine.done(project(), 'pr'))['reason'])).toMatch(/open a PR for: \./);
    expect(body(engine.prAdd(project(), { repo: '.', url: 'https://example.test/pr/1', target: null }))).toMatchObject({
      prs: [{ repo: '.', target: 'main' }],
    });
    const final = body(engine.done(project(), 'pr'));
    expect(final).toMatchObject({ action: 'done', finalize: { committed: false } });
    expect(readState(project(), 'APP-12-sign-up-page-form')?.notes).toContain(
      'Known gaps carried to the PR: see open-issues.md.',
    );

    const rep = body(engine.report(project(), null));
    expect(rep).toMatchObject({ status: 'complete' });
    expect((rep['human_signals'] as number) >= 8).toBe(true);
  });

  it('reset needs /w-reset; abandon clears the active task', () => {
    human('/w-task Fix login');
    engine.taskInit(project(), { title: 'Fix login', id: null, worktree: false });
    expect(engine.reset(project(), { to: 'intake', abandon: false }).code).toBe(2);
    human('/w-reset --abandon');
    expect(body(engine.reset(project(), { to: null, abandon: true }))).toMatchObject({ abandoned: 'fix-login' });
    expect(body(engine.next(project()))['action']).toBe('ask_ref');
  });
});

describe('hooks', () => {
  it('signals live for one human turn', () => {
    human('/w-task #1');
    expect(existsSync(join(root, '.workflow', '.signal.json'))).toBe(true);
    human('thanks, looks good');
    expect(existsSync(join(root, '.workflow', '.signal.json'))).toBe(false);
    human('/workflow:w-task continue');
    expect(JSON.parse(readFileSync(join(root, '.workflow', '.signal.json'), 'utf8'))).toMatchObject({ kind: 'advance', arg: 'continue' });
  });

  it('protects engine files and blocks force pushes', () => {
    const deny = (tool: string, input: Record<string, unknown>): boolean =>
      JSON.stringify(onPreToolUse({ cwd: root, tool_name: tool, tool_input: input }) ?? {}).includes('"deny"');
    expect(deny('Write', { file_path: join(root, '.workflow/t/state.yaml') })).toBe(true);
    expect(deny('Bash', { command: 'echo x > .workflow/.signal.json' })).toBe(true);
    expect(deny('Bash', { command: "sed -i '' s/a/b/ .workflow/t/state.yaml" })).toBe(true);
    expect(deny('Bash', { command: 'cat .workflow/t/state.yaml' })).toBe(false);
    expect(deny('Bash', { command: 'cat > .workflow/t/fix-state.yaml <<EOF' })).toBe(false);
    for (const c of ['git push --force', 'git push -f origin x', 'git push origin +main', 'git -C a push --force-with-lease']) {
      expect(deny('Bash', { command: c })).toBe(true);
    }
    for (const c of ['git push origin feat/fix-form', 'git push -u origin feat/x']) {
      expect(deny('Bash', { command: c })).toBe(false);
    }
  });

  it('limits browser navigation to localhost while a task is active', () => {
    const nav = (url: string): boolean =>
      JSON.stringify(onPreToolUse({ cwd: root, tool_name: 'mcp__chrome-devtools__navigate_page', tool_input: { url } }) ?? {}).includes('deny');
    expect(nav('https://example.com')).toBe(false); // no active task
    human('/w-task Fix login');
    engine.taskInit(project(), { title: 'Fix login', id: null, worktree: false });
    expect(nav('https://example.com')).toBe(true);
    expect(nav('http://localhost:3000/login')).toBe(false);
    expect(nav('http://127.0.0.1:5173')).toBe(false);
  });

  it('session-start injects the card; stop nudges once per phase', () => {
    human('/w-task Fix login');
    engine.taskInit(project(), { title: 'Fix login', id: null, worktree: false });
    const ss = JSON.stringify(onSessionStart({ cwd: root, source: 'startup' }, '/x/wf.mjs'));
    expect(ss).toMatch(/Active task fix-login/);
    expect(onStop({ cwd: root })).toMatchObject({ decision: 'block' });
    expect(onStop({ cwd: root })).toBeNull();
    expect(onStop({ cwd: root, stop_hook_active: true })).toBeNull();
  });

  it('is inert in projects without a workflow config', () => {
    const other = mkdtempSync(join(tmpdir(), 'nowf-'));
    expect(onPreToolUse({ cwd: other, tool_name: 'Bash', tool_input: { command: 'git push --force' } })).toBeNull();
    expect(onSessionStart({ cwd: other }, '/x')).toBeNull();
    rmSync(other, { recursive: true, force: true });
  });
});

describe('locks', () => {
  it('leases are exclusive until released or expired', () => {
    const dir = join(tmp, 'locks');
    expect(acquire(dir, 'browser', 'a', 60).acquired).toBe(true);
    expect(acquire(dir, 'browser', 'b', 60)).toMatchObject({ acquired: false, holder: { owner: 'a' } });
    expect(acquire(dir, 'browser', 'a', 60).acquired).toBe(true); // renew
    expect(release(dir, 'browser', 'b').released).toBe(false);
    expect(release(dir, 'browser', 'a').released).toBe(true);
    expect(acquire(dir, 'port:3001', 'a', 1, Date.now()).acquired).toBe(true);
    expect(acquire(dir, 'port:3001', 'b', 60, Date.now() + 5000).acquired).toBe(true); // stale taken over
    expect(status(dir, 'port:3001', Date.now() + 5000)?.owner).toBe('b');
    expect(() => acquire(dir, '../x', 'a', 1)).toThrow(/invalid/);
  });
});
