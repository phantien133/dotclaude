import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { RepoConfig } from './config.ts';

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export function run(cmd: string, args: readonly string[], cwd: string, timeoutMs = 120_000): RunResult {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 });
  return {
    code: r.status ?? (r.signal !== null ? 124 : 1),
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? (r.error?.message ?? ''),
    timedOut: r.error !== undefined && (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT',
  };
}

export function runShell(command: string, cwd: string, timeoutMs: number): RunResult {
  const r = spawnSync(command, { cwd, shell: true, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  return {
    code: r.status ?? 124,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    timedOut: r.error !== undefined && (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT',
  };
}

export function git(repoDir: string, args: readonly string[], timeoutMs?: number): RunResult {
  return run('git', ['-C', repoDir, ...args], repoDir, timeoutMs);
}

function lines(s: string): string[] {
  return s.split('\n').map((l) => l.trim()).filter((l) => l !== '');
}

export const repoDir = (root: string, repo: RepoConfig): string => (repo.path === '.' ? root : join(root, repo.path));

export function currentBranch(dir: string): string | null {
  const r = git(dir, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const b = r.stdout.trim();
  return r.code === 0 && b !== 'HEAD' ? b : null;
}

export function remoteRef(repo: RepoConfig): string {
  return `${repo.remote}/${repo.default_branch}`;
}

function refExists(dir: string, ref: string): boolean {
  return git(dir, ['rev-parse', '--verify', '--quiet', ref]).code === 0;
}

/** Base to diff the branch against: merge-base with the remote default branch (or the local one). */
export function branchBase(dir: string, repo: RepoConfig): string | null {
  for (const ref of [remoteRef(repo), repo.default_branch]) {
    if (!refExists(dir, ref)) continue;
    const mb = git(dir, ['merge-base', 'HEAD', ref]);
    if (mb.code === 0) return mb.stdout.trim();
  }
  return null;
}

export function changedOnBranch(dir: string, repo: RepoConfig): string[] {
  const base = branchBase(dir, repo);
  if (base === null) return [];
  return lines(git(dir, ['diff', '--name-only', `${base}...HEAD`]).stdout);
}

/** Uncommitted paths (tracked changes + untracked, not ignored), relative to the repo. */
export function dirtyPaths(dir: string): string[] {
  const r = git(dir, ['status', '--porcelain', '--untracked-files=all']);
  return lines(r.stdout).map((l) => l.slice(3).replace(/^"|"$/g, '').split(' -> ').pop() ?? '');
}

export function unmergedPaths(dir: string): string[] {
  return lines(git(dir, ['diff', '--name-only', '--diff-filter=U']).stdout);
}

export function countRange(dir: string, range: string): number | null {
  const r = git(dir, ['rev-list', '--count', range]);
  return r.code === 0 ? Number.parseInt(r.stdout.trim(), 10) : null;
}

export function isIgnored(dir: string, path: string): boolean {
  return git(dir, ['check-ignore', '-q', path]).code === 0;
}

export function gitCommonDir(dir: string): string | null {
  const r = git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  return r.code === 0 ? r.stdout.trim() : null;
}
