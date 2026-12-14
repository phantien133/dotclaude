#!/usr/bin/env node
// w-task workflow hook (user-prompt-submit) — thin loader for the bundled wf engine.
// Lookup order: ../skills/wf/bin/wf.mjs (installer + plugin layouts), ./lib/wf.mjs,
// then the newest installed plugin copy under ~/.claude/plugins/cache (hooks copied
// into a project by setup-dotclaude-preset-hooks). Fails open with a warning.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function findEngine() {
  for (const rel of ['../skills/wf/bin/wf.mjs', './lib/wf.mjs']) {
    const p = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(p)) return p;
  }
  const cache = join(homedir(), '.claude', 'plugins', 'cache');
  let best = null;
  const dirs = (d) => { try { return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(d, e.name)); } catch { return []; } };
  for (const market of dirs(cache)) for (const plugin of dirs(market)) for (const version of dirs(plugin)) {
    const p = join(version, 'skills', 'wf', 'bin', 'wf.mjs');
    if (!existsSync(p)) continue;
    const m = statSync(p).mtimeMs;
    if (best === null || m > best.m) best = { p, m };
  }
  return best === null ? null : best.p;
}

const wf = findEngine();
if (wf === null) {
  process.stderr.write('[w-task] wf engine not found — install the workflow preset/plugin\n');
  process.exit(0);
}
const { runHook } = await import(pathToFileURL(wf).href);
process.exit(await runHook('user-prompt-submit', wf));
