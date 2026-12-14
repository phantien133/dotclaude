// Minimal glob matcher — `**`, `*`, `?` only. Zero dependencies so it can ship
// inside the bundled wf engine. Paths are POSIX, relative, without a leading `./`.

const REGEX_SPECIALS = new Set(['\\', '^', '$', '+', '.', '(', ')', '|', '{', '}', '[', ']']);

export function normalizeRelPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+$/, '');
}

export function globToRegExp(glob: string): RegExp {
  const g = normalizeRelPath(glob);
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i] ?? '';
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else {
          re += '.*';
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if (REGEX_SPECIALS.has(c)) {
      re += `\\${c}`;
    } else {
      re += c;
    }
  }
  return new RegExp(`^${re}$`);
}

export function matchesAny(path: string, globs: readonly string[]): boolean {
  const p = normalizeRelPath(path);
  return globs.some((g) => globToRegExp(g).test(p));
}

/** True when `path` is `dir` itself or lies under it. */
export function isUnder(path: string, dir: string): boolean {
  const p = normalizeRelPath(path);
  const d = normalizeRelPath(dir);
  if (d === '' || d === '.') return true;
  return p === d || p.startsWith(`${d}/`);
}
