import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { z } from 'zod';
import { dumpYaml, loadYaml } from '../lib/yaml.ts';
import { migrateConfig, type MigrationResult, type WorkflowConfig } from './config.ts';
import { DocsManifestSchema, type DocsManifest } from './docs-manifest.ts';
import { WorkflowStateSchema, type WorkflowState } from './machine.ts';

// ── Project context ───────────────────────────────────────────────────────────

export interface Project {
  root: string;
  configPath: string;
  config: WorkflowConfig;
  configNotes: string[];
  configVersion: number;
  stateRoot: string; // absolute
  docs: DocsManifest | null;
  docsManifestPath: string | null; // absolute
  /** Docs root relative to `root` (manifest docs_root, else legacy workflow.docs_root). */
  docsRoot: string | null;
}

export const CONFIG_REL = '.claude/workflow.yaml';

export function findProjectRoot(start: string): string {
  const env = process.env['CLAUDE_PROJECT_DIR'];
  if (env !== undefined && env !== '' && existsSync(join(env, CONFIG_REL))) return env;
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, CONFIG_REL))) return dir;
    const up = dirname(dir);
    if (up === dir) return resolve(start);
    dir = up;
  }
}

export function loadProject(start: string): Project | null {
  const root = findProjectRoot(start);
  const configPath = join(root, CONFIG_REL);
  if (!existsSync(configPath)) return null;
  const migration: MigrationResult = migrateConfig(loadYaml(readFileSync(configPath, 'utf8')));
  const config = migration.config;
  const stateRoot = resolve(root, config.workflow.state_root);

  let docs: DocsManifest | null = null;
  let docsManifestPath: string | null = null;
  if (config.workflow.docs_manifest !== null) {
    docsManifestPath = resolve(root, config.workflow.docs_manifest);
    docs = DocsManifestSchema.parse(loadYaml(readFileSync(docsManifestPath, 'utf8')));
  }
  const legacyDocsRoot = (config.workflow as Record<string, unknown>)['docs_root'];
  const docsRoot = docs !== null ? docs.docs_root : typeof legacyDocsRoot === 'string' ? legacyDocsRoot : null;

  return {
    root,
    configPath,
    config,
    configNotes: migration.notes,
    configVersion: migration.from_version,
    stateRoot,
    docs,
    docsManifestPath,
    docsRoot,
  };
}

export function rel(p: Project, abs: string): string {
  const r = relative(p.root, abs);
  return r === '' ? '.' : r;
}

export function absUnder(p: Project, maybeRel: string): string {
  return isAbsolute(maybeRel) ? maybeRel : resolve(p.root, maybeRel);
}

// ── Files ─────────────────────────────────────────────────────────────────────

function atomicWrite(path: string, data: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data, 'utf8');
  renameSync(tmp, path);
}

export const taskDir = (p: Project, task: string): string => join(p.stateRoot, task);
const currentPath = (p: Project): string => join(p.stateRoot, 'current');
const statePath = (p: Project, task: string): string => join(taskDir(p, task), 'state.yaml');
export const signalPath = (p: Project): string => join(p.stateRoot, '.signal.json');

export function currentTask(p: Project): string | null {
  const f = currentPath(p);
  if (!existsSync(f)) return null;
  const t = readFileSync(f, 'utf8').trim();
  return t === '' ? null : t;
}

export function setCurrentTask(p: Project, task: string | null): void {
  if (task === null) rmSync(currentPath(p), { force: true });
  else atomicWrite(currentPath(p), `${task}\n`);
}

export function readState(p: Project, task: string): WorkflowState | null {
  const f = statePath(p, task);
  if (!existsSync(f)) return null;
  return WorkflowStateSchema.parse(loadYaml(readFileSync(f, 'utf8')));
}

export function writeState(p: Project, state: WorkflowState): void {
  const valid = WorkflowStateSchema.parse(state);
  const header = '# Written by the wf engine — do not edit by hand (blocked by the w-task hooks).\n';
  atomicWrite(statePath(p, state.task), header + dumpYaml(valid));
}

export function appendEvent(p: Project, task: string, type: string, data: Record<string, unknown> = {}): void {
  const f = join(taskDir(p, task), 'events.jsonl');
  mkdirSync(dirname(f), { recursive: true });
  appendFileSync(f, `${JSON.stringify({ ts: new Date().toISOString(), type, ...data })}\n`, 'utf8');
}

export interface WfEvent {
  ts: string;
  type: string;
  [k: string]: unknown;
}

export function readEvents(p: Project, task: string): WfEvent[] {
  const f = join(taskDir(p, task), 'events.jsonl');
  if (!existsSync(f)) return [];
  return readFileSync(f, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as WfEvent];
      } catch {
        return [];
      }
    });
}

// ── Human signal (written only by the UserPromptSubmit hook) ──────────────────

export const SIGNAL_TTL_MS = 30 * 60 * 1000;

export const SignalSchema = z
  .object({
    kind: z.enum(['advance', 'reset']),
    arg: z.string(),
    nonce: z.string().min(8),
    issued_at: z.string(),
    session_id: z.string().nullable(),
  })
  .strict();
export type Signal = z.infer<typeof SignalSchema>;

export function readSignal(p: Project, now = Date.now()): Signal | null {
  const f = signalPath(p);
  if (!existsSync(f)) return null;
  try {
    const s = SignalSchema.parse(JSON.parse(readFileSync(f, 'utf8')));
    if (now - Date.parse(s.issued_at) > SIGNAL_TTL_MS) return null;
    return s;
  } catch {
    return null;
  }
}

export function writeSignal(p: Project, s: Signal): void {
  atomicWrite(signalPath(p), JSON.stringify(s));
}

export function clearSignal(p: Project): void {
  rmSync(signalPath(p), { force: true });
}

export function fileExists(path: string): boolean {
  return existsSync(path);
}

export function readText(path: string): string {
  return readFileSync(path, 'utf8');
}
