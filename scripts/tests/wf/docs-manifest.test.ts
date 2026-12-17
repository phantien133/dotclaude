import { describe, it, expect } from 'vitest';
import { globToRegExp, matchesAny, isUnder } from '../../wf/glob.ts';
import {
  DocsManifestSchema,
  evaluateDocGate,
  moduleDocDir,
  modulesForFile,
  resolveDocPaths,
} from '../../wf/docs-manifest.ts';

describe('glob', () => {
  it('matches ** across segments and * within one', () => {
    expect(globToRegExp('src/modules/auth/**').test('src/modules/auth/a/b.ts')).toBe(true);
    expect(globToRegExp('src/**/*.ts').test('src/x.ts')).toBe(true);
    expect(globToRegExp('src/*.ts').test('src/a/x.ts')).toBe(false);
    expect(globToRegExp('a?.md').test('ab.md')).toBe(true);
    expect(globToRegExp('a.md').test('aXmd')).toBe(false);
  });
  it('normalizes ./ prefixes', () => {
    expect(matchesAny('./app/models/user.rb', ['app/models/**'])).toBe(true);
    expect(isUnder('docs/modules/01-auth/api.md', './docs/modules/01-auth/')).toBe(true);
    expect(isUnder('docs/modules/01-authx/api.md', 'docs/modules/01-auth')).toBe(false);
  });
});

const base = {
  version: 1,
  modules: [
    { id: '01', name: 'auth', code: ['apps/api/src/modules/auth/**', 'apps/web/src/features/auth/**'] },
    { id: '02', name: 'billing', code: ['src/**'], repo: 'services/billing' },
  ],
};

describe('DocsManifestSchema', () => {
  it('applies defaults', () => {
    const m = DocsManifestSchema.parse(base);
    expect(m.docs_root).toBe('docs');
    expect(m.layout).toBe('standard');
    expect(m.modules[0]?.repo).toBe('.');
    expect(m.rules.module_docs_follow_code).toBe(true);
  });
  it('rejects duplicate modules and bad ids', () => {
    expect(() =>
      DocsManifestSchema.parse({ ...base, modules: [base.modules[0], { ...base.modules[0], id: '03' }] }),
    ).toThrow(/duplicate/);
    expect(() => DocsManifestSchema.parse({ version: 1, modules: [{ id: '1', name: 'a', code: ['x'] }] })).toThrow();
  });
  it('rejects path overrides on the standard layout', () => {
    expect(() => DocsManifestSchema.parse({ ...base, paths: { adr: 'adr' } })).toThrow(/custom/);
    expect(() => DocsManifestSchema.parse({ ...base, layout: 'custom', paths: { adr: 'adr' } })).not.toThrow();
  });
});

describe('resolution', () => {
  it('resolves standard and custom paths', () => {
    const std = resolveDocPaths(DocsManifestSchema.parse(base));
    expect(std.adr).toBe('docs/overview/adr');
    expect(std.master_erd).toBe('docs/database/diagrams/00-overview-erd.puml');
    const custom = resolveDocPaths(
      DocsManifestSchema.parse({
        ...base,
        docs_root: 'streaming-docs/documents',
        layout: 'custom',
        paths: { oq: 'overview/open-questions.md', master_erd: null },
      }),
    );
    expect(custom.oq).toBe('streaming-docs/documents/overview/open-questions.md');
    expect(custom.master_erd).toBeNull();
  });
  it('maps files to modules per repo', () => {
    const m = DocsManifestSchema.parse(base);
    expect(modulesForFile(m, '.', 'apps/web/src/features/auth/form.tsx').map((x) => x.name)).toEqual(['auth']);
    expect(modulesForFile(m, '.', 'src/a.ts')).toEqual([]);
    expect(modulesForFile(m, 'services/billing', 'src/a.ts').map((x) => x.name)).toEqual(['billing']);
    expect(moduleDocDir(m, m.modules[0]!)).toBe('docs/modules/01-auth');
  });
});

describe('evaluateDocGate', () => {
  const m = DocsManifestSchema.parse(base);
  it('fails when module code changes without module docs', () => {
    const r = evaluateDocGate(m, { '.': ['apps/api/src/modules/auth/svc.ts'], 'services/billing': ['src/x.ts'] });
    expect(r.pass).toBe(false);
    expect(r.touched_modules.sort()).toEqual(['01-auth', '02-billing']);
    expect(r.violations.map((v) => v.module).sort()).toEqual(['01-auth', '02-billing']);
  });
  it('passes when every touched module has a doc change in the main repo', () => {
    const r = evaluateDocGate(m, {
      '.': ['apps/api/src/modules/auth/svc.ts', 'docs/modules/01-auth/features/login.md', 'docs/modules/02-billing/api.md'],
      'services/billing': ['src/x.ts'],
    });
    expect(r).toMatchObject({ pass: true, violations: [] });
  });
  it('enforces master ERD sync', () => {
    const r = evaluateDocGate(m, { '.': ['docs/database/diagrams/01-auth-erd.puml'] });
    expect(r.violations[0]?.rule).toBe('master_erd_sync');
    const ok = evaluateDocGate(m, {
      '.': ['docs/database/diagrams/01-auth-erd.puml', 'docs/database/diagrams/00-overview-erd.puml'],
    });
    expect(ok.pass).toBe(true);
  });
});
