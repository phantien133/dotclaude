import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { gitCommonDir } from './git.ts';

// Cross-session resource leases (browser MCP, dev-server port). Stored in the git
// common dir so every worktree of the repo sees the same lock.

export interface Lease {
  resource: string;
  owner: string;
  acquired_at: string;
  expires_at: string;
}

export type AcquireResult = { acquired: true; lease: Lease } | { acquired: false; holder: Lease };

export function lockDir(root: string, fallback: string): string {
  const common = gitCommonDir(root);
  return common !== null ? join(common, 'wf-locks') : join(fallback, '.locks');
}

function safeName(resource: string): string {
  if (!/^[a-z0-9][a-z0-9:._-]*$/i.test(resource)) throw new Error(`invalid lock resource "${resource}"`);
  return `${resource.replace(/:/g, '_')}.json`;
}

function read(file: string): Lease | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Lease;
  } catch {
    return null;
  }
}

export function acquire(dir: string, resource: string, owner: string, ttlSeconds: number, now = Date.now()): AcquireResult {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, safeName(resource));
  for (let attempt = 0; attempt < 2; attempt++) {
    const held = existsSync(file) ? read(file) : null;
    if (held !== null) {
      const expired = Date.parse(held.expires_at) <= now;
      if (!expired && held.owner !== owner) return { acquired: false, holder: held };
      rmSync(file, { force: true }); // own lease (renew) or stale
    }
    const lease: Lease = {
      resource,
      owner,
      acquired_at: new Date(now).toISOString(),
      expires_at: new Date(now + ttlSeconds * 1000).toISOString(),
    };
    try {
      const fd = openSync(file, 'wx');
      writeSync(fd, JSON.stringify(lease));
      closeSync(fd);
      return { acquired: true, lease };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      // Lost a race — re-read and decide again.
    }
  }
  const holder = read(file);
  if (holder === null) throw new Error(`could not acquire ${resource}`);
  return { acquired: false, holder };
}

export function release(dir: string, resource: string, owner: string): { released: boolean; holder: Lease | null } {
  const file = join(dir, safeName(resource));
  const held = existsSync(file) ? read(file) : null;
  if (held === null) return { released: false, holder: null };
  if (held.owner !== owner) return { released: false, holder: held };
  rmSync(file, { force: true });
  return { released: true, holder: null };
}

export function status(dir: string, resource: string, now = Date.now()): Lease | null {
  const file = join(dir, safeName(resource));
  const held = existsSync(file) ? read(file) : null;
  return held !== null && Date.parse(held.expires_at) > now ? held : null;
}
