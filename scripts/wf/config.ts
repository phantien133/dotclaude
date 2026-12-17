import { z } from 'zod';

// ── workflow.yaml v4 ──────────────────────────────────────────────────────────
// v1–v3 files are migrated in memory by `migrateConfig` — the file on disk is only
// rewritten by /w-setup.

const RepoSchema = z
  .object({
    path: z.string().min(1),
    default_branch: z.string().min(1),
    remote: z.string().min(1).default('origin'),
  })
  .strict();
export type RepoConfig = z.infer<typeof RepoSchema>;

const nullableStr = z.string().min(1).nullable().default(null);

export const WorkflowConfigSchema = z
  .object({
    version: z.literal(4),
    repos: z.array(RepoSchema).min(1),
    issue_tracker: z
      .object({ type: z.enum(['github', 'gitlab', 'plane', 'jira', 'linear', 'none']).default('none') })
      .passthrough()
      .default({ type: 'none' }),
    workflow: z
      .object({
        state_root: z.string().min(1).default('.workflow'),
        docs_manifest: nullableStr, // path to docs.yaml, relative to the main workspace
      })
      .passthrough()
      .default({}),
    project: z
      .object({
        test_command: nullableStr,
        typecheck_command: nullableStr,
        lint_command: nullableStr,
        src_dirs: z.array(z.string()).default([]),
        test_layers: z.array(z.string()).default(['unit']),
        dev_server_command: nullableStr,
        dev_server_port: z.number().int().positive().nullable().default(null),
        codegraph: z
          .object({
            enabled: z.union([z.boolean(), z.literal('auto')]).default('auto'),
            auto_index: z.boolean().default(true),
          })
          .passthrough()
          .default({}),
      })
      .passthrough()
      .default({}),
    verify: z
      .object({
        acceptance: z.boolean().default(true),
        visual: z.union([z.boolean(), z.literal('auto')]).default('auto'),
        max_loops: z.number().int().min(1).max(10).default(3),
        browser_wait_seconds: z.number().int().min(0).default(180),
        check_timeout_seconds: z.number().int().min(10).default(900),
      })
      .strict()
      .default({}),
    enforce: z
      .object({
        localhost_only: z.boolean().default(true),
        block_force_push: z.boolean().default(true),
        // Deny Write/Edit outside the task folder + docs root before the plan is approved.
        code_edit_lock: z.boolean().default(true),
        stop_nudge: z.boolean().default(true),
      })
      .strict()
      .default({}),
    pr: z
      .object({
        draft: z.boolean().default(true),
        template: nullableStr,
        tool: z.enum(['gh', 'glab', 'auto']).default('auto'),
      })
      .passthrough()
      .default({}),
  })
  .strict();
export type WorkflowConfig = z.infer<typeof WorkflowConfigSchema>;

// ── Migration ─────────────────────────────────────────────────────────────────

type Raw = Record<string, unknown>;

function obj(v: unknown): Raw {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {};
}

const V3_DOC_FIELDS = [
  'docs_root',
  'module_docs_root',
  'feature_records_subdir',
  'api_docs_filename',
  'workflow_links_filename',
  'db_docs_root',
  'diagrams_root',
  'master_erd_path',
  'oq_docs_path',
  'adr_docs_path',
] as const;

export interface MigrationResult {
  config: WorkflowConfig;
  from_version: number;
  notes: string[];
}

/** Accepts any workflow.yaml version (1–4) and returns a validated v4 config. */
export function migrateConfig(input: unknown): MigrationResult {
  const raw = obj(input);
  const version = typeof raw['version'] === 'number' ? raw['version'] : 1;
  const notes: string[] = [];
  if (version === 4) {
    return { config: WorkflowConfigSchema.parse(raw), from_version: 4, notes };
  }
  if (version > 4 || version < 1) throw new Error(`unsupported workflow.yaml version ${version}`);

  const pr = obj(raw['pr']);
  const workflow = { ...obj(raw['workflow']) };
  const project = { ...obj(raw['project']) };
  const verify = obj(raw['verify']);

  let repos = raw['repos'];
  if (!Array.isArray(repos)) {
    const branch = typeof pr['default_branch'] === 'string' ? pr['default_branch'] : 'main';
    repos = [{ path: '.', default_branch: branch, remote: 'origin' }];
    notes.push(`repos synthesized from pr.default_branch (${branch})`);
  }

  // v3 doc path fields are kept (passthrough) for helper skills, but the doc gate
  // only runs from a docs.yaml manifest.
  const hasLegacyDocs = V3_DOC_FIELDS.some((k) => typeof workflow[k] === 'string');
  if (workflow['docs_manifest'] === undefined) {
    workflow['docs_manifest'] = null;
    if (hasLegacyDocs) {
      notes.push('v3 doc paths found — write docs.yaml (docs/PROJECT-DOCS.md) to enable the doc gate');
    }
  }
  delete project['module_glob'];
  delete project['schema_paths'];
  const codegraph = { ...obj(project['codegraph']) };
  delete codegraph['sync_phases'];
  project['codegraph'] = codegraph;

  const { default_branch: _drop, ...prRest } = pr;
  void _drop;

  const migrated = {
    version: 4,
    repos,
    issue_tracker: raw['issue_tracker'] ?? { type: 'none' },
    workflow,
    project,
    verify: {
      ...(verify['acceptance'] !== undefined && { acceptance: verify['acceptance'] }),
      ...(verify['visual'] !== undefined && { visual: verify['visual'] }),
      ...(verify['max_loops'] !== undefined && { max_loops: verify['max_loops'] }),
      ...(verify['browser_wait_seconds'] !== undefined && {
        browser_wait_seconds: verify['browser_wait_seconds'],
      }),
    },
    pr: prRest,
  };
  notes.unshift(`workflow.yaml is version ${version}; migrated to 4 in memory — run /w-setup to rewrite it`);
  return { config: WorkflowConfigSchema.parse(migrated), from_version: version, notes };
}

export function mainRepo(config: WorkflowConfig): RepoConfig {
  return config.repos.find((r) => r.path === '.') ?? (config.repos[0] as RepoConfig);
}
