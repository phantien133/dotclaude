import { describe, it, expect } from 'vitest';
import { migrateConfig, mainRepo } from '../../wf/config.ts';

describe('migrateConfig', () => {
  it('parses v4 with defaults', () => {
    const r = migrateConfig({ version: 4, repos: [{ path: '.', default_branch: 'main' }] });
    expect(r.from_version).toBe(4);
    expect(r.config.workflow.state_root).toBe('.workflow');
    expect(r.config.enforce).toEqual({ localhost_only: true, block_force_push: true, code_edit_lock: true, stop_nudge: true });
    expect(r.config.verify.max_loops).toBe(3);
    expect(mainRepo(r.config).default_branch).toBe('main');
  });
  it('migrates v1 (no repos) from pr.default_branch', () => {
    const r = migrateConfig({ pr: { default_branch: 'master', draft: false }, project: { test_command: 'pnpm test' } });
    expect(r.from_version).toBe(1);
    expect(r.config.repos).toEqual([{ path: '.', default_branch: 'master', remote: 'origin' }]);
    expect(r.config.pr.draft).toBe(false);
    expect(r.config.project.test_command).toBe('pnpm test');
    expect(r.notes[0]).toMatch(/version 1/);
  });
  it('migrates v3, keeps legacy doc fields and flags the missing manifest', () => {
    const r = migrateConfig({
      version: 3,
      repos: [{ path: '.', default_branch: 'main', remote: 'origin' }],
      workflow: { state_root: 'docs/workflow', docs_root: 'docs', module_docs_root: 'docs/modules' },
      project: { module_glob: 'src/modules/*', codegraph: { enabled: 'auto', sync_phases: ['0b'] } },
      verify: { max_loops: 2 },
    });
    expect(r.config.workflow.state_root).toBe('docs/workflow');
    expect(r.config.workflow.docs_manifest).toBeNull();
    expect((r.config.workflow as Record<string, unknown>)['module_docs_root']).toBe('docs/modules');
    expect(r.config.verify.max_loops).toBe(2);
    expect(r.notes.some((n) => n.includes('docs.yaml'))).toBe(true);
  });
  it('rejects unknown versions', () => {
    expect(() => migrateConfig({ version: 9 })).toThrow(/unsupported/);
  });
});
