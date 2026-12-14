import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundleWf, WF_OUTFILE } from '../../build-wf.ts';
import { REPO_ROOT } from '../../lib/paths.ts';

const WORKFLOW = join(REPO_ROOT, 'claudekit', 'dotclaude', 'workflow');

describe('wf bundle', () => {
  it('committed wf.mjs matches scripts/wf/ (run `pnpm build:wf`)', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'wfb-')), 'wf.mjs');
    await bundleWf(out);
    expect(readFileSync(out, 'utf8') === readFileSync(WF_OUTFILE, 'utf8')).toBe(true);
  }, 30_000);

  it('hook loaders run the bundle from an installed .claude/ layout', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'wfi-'));
    const claude = join(tmp, '.claude');
    // Mirror an installed project: .claude/hooks/*.mjs + .claude/skills/wf/bin/wf.mjs
    mkdirSync(join(claude, 'skills', 'wf', 'bin'), { recursive: true });
    cpSync(WF_OUTFILE, join(claude, 'skills', 'wf', 'bin', 'wf.mjs'));
    cpSync(join(WORKFLOW, 'hooks'), join(claude, 'hooks'), { recursive: true });
    writeFileSync(join(claude, 'workflow.yaml'), 'version: 4\nrepos:\n  - { path: ".", default_branch: main }\n');
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: tmp });

    const hook = (name: string, input: Record<string, unknown>): string => {
      const r = spawnSync('node', [join(claude, 'hooks', `wf-${name}.mjs`)], {
        cwd: tmp,
        input: JSON.stringify({ cwd: tmp, ...input }),
        encoding: 'utf8',
        env: { ...process.env, CLAUDE_PROJECT_DIR: tmp },
      });
      expect(r.status).toBe(0);
      return r.stdout;
    };
    expect(hook('pre-tool-use', { tool_name: 'Bash', tool_input: { command: 'git push --force' } })).toMatch(/"deny"/);
    expect(hook('pre-tool-use', { tool_name: 'Bash', tool_input: { command: 'ls' } })).toBe('');
    hook('user-prompt-submit', { prompt: '/w-task Add login form' });
    const next = spawnSync('node', [join(claude, 'skills', 'wf', 'bin', 'wf.mjs'), 'next'], { cwd: tmp, encoding: 'utf8' });
    expect(JSON.parse(next.stdout)).toMatchObject({ action: 'start', ref: 'Add login form' });
    expect(hook('session-start', { source: 'startup' })).toMatch(/wf CLI: node/);
    rmSync(tmp, { recursive: true, force: true });
  }, 30_000);

  it('hooks copied into a project find the engine in the plugin cache', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'wfp-'));
    const home = join(tmp, 'home');
    const proj = join(tmp, 'proj');
    const engineDir = join(home, '.claude', 'plugins', 'cache', 'dotclaude', 'workflow', '1.0.0', 'skills', 'wf', 'bin');
    mkdirSync(engineDir, { recursive: true });
    cpSync(WF_OUTFILE, join(engineDir, 'wf.mjs'));
    mkdirSync(join(proj, '.claude', 'hooks'), { recursive: true });
    cpSync(join(WORKFLOW, 'hooks', 'wf-pre-tool-use.mjs'), join(proj, '.claude', 'hooks', 'wf-pre-tool-use.mjs'));
    writeFileSync(join(proj, '.claude', 'workflow.yaml'), 'version: 4\nrepos:\n  - { path: ".", default_branch: main }\n');
    const r = spawnSync('node', [join(proj, '.claude', 'hooks', 'wf-pre-tool-use.mjs')], {
      cwd: proj,
      input: JSON.stringify({ cwd: proj, tool_name: 'Bash', tool_input: { command: 'git push --force' } }),
      encoding: 'utf8',
      env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: proj },
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/"deny"/);
    rmSync(tmp, { recursive: true, force: true });
  }, 30_000);
});
