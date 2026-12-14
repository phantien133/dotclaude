#!/usr/bin/env node
// w-task workflow hook (user-prompt-submit) — thin loader for the wf engine bundled at
// ../skills/wf/bin/wf.mjs (same relative layout in .claude/, ~/.claude/ and plugins).
// Fails open: if the engine is missing, the hook prints a warning and allows.
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const wf = fileURLToPath(new URL('../skills/wf/bin/wf.mjs', import.meta.url));
if (!existsSync(wf)) {
  process.stderr.write('[w-task] wf engine not found at ' + wf + ' — install the wf skill\n');
  process.exit(0);
}
const { runHook } = await import(pathToFileURL(wf).href);
process.exit(await runHook('user-prompt-submit', wf));
