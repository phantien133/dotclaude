import { z } from 'zod';
import { isUnder, matchesAny, normalizeRelPath } from './glob.ts';

// ── Schema ────────────────────────────────────────────────────────────────────
// `docs.yaml` — single source of truth for a project's documentation layout.
// See docs/PROJECT-DOCS.md for the standard it encodes.

export const DOCS_LAYOUTS = ['standard', 'custom'] as const;

export const DEFAULT_DOC_PATHS = {
  modules: 'modules',
  architecture: 'overview/architecture.md',
  adr: 'overview/adr',
  oq: 'overview/open-questions.md',
  glossary: 'overview/glossary.md',
  database: 'database',
  diagrams: 'database/diagrams',
  master_erd: 'database/diagrams/00-overview-erd.puml',
  runbooks: 'runbooks',
} as const;

export type DocPathKey = keyof typeof DEFAULT_DOC_PATHS;

const DocPathsSchema = z
  .object({
    modules: z.string().min(1).optional(),
    architecture: z.string().min(1).optional(),
    adr: z.string().min(1).optional(),
    oq: z.string().min(1).optional(),
    glossary: z.string().min(1).optional(),
    database: z.string().min(1).optional(),
    diagrams: z.string().min(1).optional(),
    master_erd: z.string().min(1).nullable().optional(),
    runbooks: z.string().min(1).optional(),
  })
  .strict();

const ModuleFilesSchema = z
  .object({
    readme: z.string().min(1).default('README.md'),
    features: z.string().min(1).default('features'),
    api: z.string().min(1).default('api.md'),
    data: z.string().min(1).default('data.md'),
  })
  .strict();

export const DocsModuleSchema = z
  .object({
    id: z.string().regex(/^\d{2,3}$/, 'module id must be a 2–3 digit ordering prefix, e.g. "01"'),
    name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'module name must be kebab-case'),
    title: z.string().min(1).optional(),
    // Globs (relative to the module's repo root) of the code this module owns.
    code: z.array(z.string().min(1)).min(1),
    // Which repo in workflow.yaml `repos[]` holds that code. "." = main workspace.
    repo: z.string().min(1).default('.'),
    // Override the module's doc folder (relative to docs_root). Default: <modules>/<id>-<name>.
    docs: z.string().min(1).optional(),
    depends_on: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type DocsModule = z.infer<typeof DocsModuleSchema>;

export const DocsManifestSchema = z
  .object({
    version: z.literal(1),
    // Relative to the repo that holds docs.yaml (the main workspace).
    docs_root: z.string().min(1).default('docs'),
    layout: z.enum(DOCS_LAYOUTS).default('standard'),
    paths: DocPathsSchema.default({}),
    module_files: ModuleFilesSchema.default({}),
    modules: z.array(DocsModuleSchema).default([]),
    rules: z
      .object({
        // Code change in a module requires a doc change in that module's folder.
        module_docs_follow_code: z.boolean().default(true),
        // Any sub-ERD change requires a master ERD change.
        master_erd_sync: z.boolean().default(true),
      })
      .strict()
      .default({}),
  })
  .strict()
  .superRefine((m, ctx) => {
    const seen = new Set<string>();
    for (const [i, mod] of m.modules.entries()) {
      for (const key of [mod.id, mod.name]) {
        if (seen.has(key)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['modules', i],
            message: `duplicate module id/name "${key}"`,
          });
        }
        seen.add(key);
      }
    }
    if (m.layout === 'standard' && Object.keys(m.paths).length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paths'],
        message: 'layout "standard" does not take path overrides — use layout "custom"',
      });
    }
  });
export type DocsManifest = z.infer<typeof DocsManifestSchema>;

// ── Resolution ────────────────────────────────────────────────────────────────

export type ResolvedDocPaths = { root: string } & Record<Exclude<DocPathKey, 'master_erd'>, string> & {
  master_erd: string | null;
};

/** Paths relative to the main workspace root. */
export function resolveDocPaths(m: DocsManifest): ResolvedDocPaths {
  const root = normalizeRelPath(m.docs_root);
  const join = (p: string): string => (root === '' ? p : `${root}/${normalizeRelPath(p)}`);
  const pick = (k: DocPathKey): string => {
    const override = m.paths[k];
    return join(typeof override === 'string' ? override : DEFAULT_DOC_PATHS[k]);
  };
  const erd = m.paths.master_erd;
  return {
    root,
    modules: pick('modules'),
    architecture: pick('architecture'),
    adr: pick('adr'),
    oq: pick('oq'),
    glossary: pick('glossary'),
    database: pick('database'),
    diagrams: pick('diagrams'),
    runbooks: pick('runbooks'),
    master_erd: erd === null ? null : pick('master_erd'),
  };
}

export function moduleDocDir(m: DocsManifest, mod: DocsModule): string {
  const paths = resolveDocPaths(m);
  if (mod.docs !== undefined) {
    return paths.root === '' ? normalizeRelPath(mod.docs) : `${paths.root}/${normalizeRelPath(mod.docs)}`;
  }
  return `${paths.modules}/${mod.id}-${mod.name}`;
}

export function modulesForFile(m: DocsManifest, repo: string, file: string): DocsModule[] {
  const r = normalizeRelPath(repo) || '.';
  return m.modules.filter((mod) => (normalizeRelPath(mod.repo) || '.') === r && matchesAny(file, mod.code));
}

// ── Doc gate (pure) ───────────────────────────────────────────────────────────

export interface ChangedFiles {
  /** repo path ("." = main workspace) → files changed on the branch, relative to that repo. */
  [repo: string]: string[];
}

export interface DocGateViolation {
  rule: 'module_docs_follow_code' | 'master_erd_sync';
  module?: string;
  message: string;
  required: string;
  triggered_by: string[];
}

export interface DocGateResult {
  pass: boolean;
  touched_modules: string[];
  violations: DocGateViolation[];
}

export function evaluateDocGate(m: DocsManifest, changed: ChangedFiles): DocGateResult {
  const mainChanged = (changed['.'] ?? []).map(normalizeRelPath);
  const violations: DocGateViolation[] = [];
  const touched = new Map<string, { mod: DocsModule; files: string[] }>();

  for (const [repo, files] of Object.entries(changed)) {
    for (const f of files) {
      const rel = normalizeRelPath(f);
      for (const mod of modulesForFile(m, repo, rel)) {
        const key = `${mod.id}-${mod.name}`;
        const entry = touched.get(key) ?? { mod, files: [] };
        entry.files.push(repo === '.' ? rel : `${normalizeRelPath(repo)}/${rel}`);
        touched.set(key, entry);
      }
    }
  }

  if (m.rules.module_docs_follow_code) {
    for (const [key, { mod, files }] of touched) {
      const dir = moduleDocDir(m, mod);
      if (!mainChanged.some((f) => isUnder(f, dir))) {
        violations.push({
          rule: 'module_docs_follow_code',
          module: key,
          message: `module ${key} has code changes but no doc change under ${dir}/`,
          required: `${dir}/`,
          triggered_by: files,
        });
      }
    }
  }

  const paths = resolveDocPaths(m);
  if (m.rules.master_erd_sync && paths.master_erd !== null) {
    const erd = paths.master_erd;
    const subErds = mainChanged.filter(
      (f) => isUnder(f, paths.diagrams) && f.endsWith('.puml') && f !== erd,
    );
    if (subErds.length > 0 && !mainChanged.includes(erd)) {
      violations.push({
        rule: 'master_erd_sync',
        message: `sub-ERD changed without a master ERD update (${erd})`,
        required: erd,
        triggered_by: subErds,
      });
    }
  }

  return { pass: violations.length === 0, touched_modules: [...touched.keys()], violations };
}
