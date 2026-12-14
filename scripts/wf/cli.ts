import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadYaml } from '../lib/yaml.ts';
import { DocsManifestSchema, resolveDocPaths, moduleDocDir } from './docs-manifest.ts';
import * as engine from './engine.ts';
import { onPreToolUse, onSessionStart, onStop, onUserPromptSubmit, type HookInput } from './hooks.ts';
import { loadProject } from './io.ts';

export const WF_VERSION = '4.0.0';

const USAGE = `wf ${WF_VERSION} — w-task workflow engine. Prints JSON.

  wf next                         consume the developer's /w-task signal; say what to do
  wf task init --title T [--id ID] [--worktree]
  wf done [<phase>]               evaluate the current phase and transition
  wf status | wf report [<task>] | wf config
  wf flag set <has_ui|figma_url|codegraph|module> <value>
  wf pr add --repo <path> --url <url> [--target <branch>]
  wf block --reason <text>
  wf reset (--to <phase> | --abandon)        needs /w-reset from the developer
  wf gate <docs|checks>
  wf lock <acquire|release|status> <resource> [--ttl s] [--owner id]
  wf docs <validate|paths> [<docs.yaml>]
  wf hook <session-start|user-prompt-submit|pre-tool-use|stop>   (stdin: hook JSON)

Exit codes: 0 ok · 1 error · 2 refused (gate closed or human signal missing).`;

interface Args {
  pos: string[];
  opt: Record<string, string>;
  flags: Set<string>;
}

function parse(argv: readonly string[]): Args {
  const pos: string[] = [];
  const opt: Record<string, string> = {};
  const flags = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const v = argv[i + 1];
      if (v !== undefined && !v.startsWith('--')) {
        opt[key] = v;
        i++;
      } else {
        flags.add(key);
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, opt, flags };
}

function print(o: engine.Out): number {
  process.stdout.write(`${JSON.stringify(o.body, null, 2)}\n`);
  return o.code;
}

function docsCmd(a: Args): engine.Out {
  const [, op, file] = a.pos;
  const path = file ?? 'docs/docs.yaml';
  try {
    const m = DocsManifestSchema.parse(loadYaml(readFileSync(path, 'utf8')));
    if (op === 'validate') return { code: 0, body: { valid: true, modules: m.modules.length } };
    if (op === 'paths') {
      return {
        code: 0,
        body: { ...resolveDocPaths(m), module_files: m.module_files, modules: m.modules.map((x) => ({ ...x, dir: moduleDocDir(m, x) })) },
      };
    }
    return { code: 1, body: { error: 'docs op is validate | paths' } };
  } catch (e) {
    return { code: 2, body: { valid: false, error: e instanceof Error ? e.message : String(e) } };
  }
}

export function runCli(argv: readonly string[], cwd = process.cwd()): number {
  const a = parse(argv);
  const [cmd, sub] = a.pos;
  if (cmd === undefined || cmd === 'help' || a.flags.has('help')) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (cmd === 'version') return print({ code: 0, body: { version: WF_VERSION } });
  if (cmd === 'docs') return print(docsCmd(a));

  let p;
  try {
    p = loadProject(cwd);
  } catch (e) {
    return print({ code: 1, body: { error: `invalid config: ${e instanceof Error ? e.message : String(e)}` } });
  }
  if (p === null) return print({ code: 1, body: { error: 'no .claude/workflow.yaml — run /w-setup first' } });

  try {
    switch (cmd) {
      case 'next':
        return print(engine.next(p));
      case 'task':
        if (sub !== 'init' || a.opt['title'] === undefined) return print({ code: 1, body: { error: 'usage: wf task init --title T [--id ID] [--worktree]' } });
        return print(engine.taskInit(p, { title: a.opt['title'], id: a.opt['id'] ?? null, worktree: a.flags.has('worktree') }));
      case 'done':
        return print(engine.done(p, sub ?? null));
      case 'status':
        return print(engine.statusCmd(p));
      case 'report':
        return print(engine.report(p, sub ?? null));
      case 'config':
        return print(engine.configCmd(p));
      case 'flag': {
        const [, , key, value] = a.pos;
        if (sub !== 'set' || key === undefined || value === undefined) return print({ code: 1, body: { error: 'usage: wf flag set <key> <value>' } });
        return print(engine.flagSet(p, key, value));
      }
      case 'pr': {
        const repo = a.opt['repo'];
        const url = a.opt['url'];
        if (sub !== 'add' || repo === undefined || url === undefined) return print({ code: 1, body: { error: 'usage: wf pr add --repo <path> --url <url>' } });
        return print(engine.prAdd(p, { repo, url, target: a.opt['target'] ?? null }));
      }
      case 'block': {
        const reason = a.opt['reason'];
        if (reason === undefined) return print({ code: 1, body: { error: 'usage: wf block --reason <text>' } });
        return print(engine.blockTask(p, reason));
      }
      case 'reset':
        return print(engine.reset(p, { to: a.opt['to'] ?? null, abandon: a.flags.has('abandon') }));
      case 'gate':
        return print(engine.gate(p, sub ?? ''));
      case 'lock': {
        const resource = a.pos[2];
        if (sub === undefined || resource === undefined) return print({ code: 1, body: { error: 'usage: wf lock <op> <resource>' } });
        const ttl = Number.parseInt(a.opt['ttl'] ?? '900', 10);
        return print(engine.lock(p, { op: sub, resource, owner: a.opt['owner'] ?? null, ttl: Number.isFinite(ttl) ? ttl : 900 }));
      }
      default:
        process.stdout.write(`${USAGE}\n`);
        return 1;
    }
  } catch (e) {
    return print({ code: 1, body: { error: e instanceof Error ? e.message : String(e) } });
  }
}

/** Entry for the hook loaders: reads hook JSON on stdin, prints the decision. Fails open. */
export async function runHook(event: string, wfPath = selfPath()): Promise<number> {
  let raw = '';
  for await (const chunk of process.stdin) raw += String(chunk);
  let input: HookInput = {};
  try {
    input = raw.trim() === '' ? {} : (JSON.parse(raw) as HookInput);
  } catch {
    return 0;
  }
  try {
    const out =
      event === 'user-prompt-submit'
        ? onUserPromptSubmit(input)
        : event === 'pre-tool-use'
          ? onPreToolUse(input)
          : event === 'session-start'
            ? onSessionStart(input, wfPath)
            : event === 'stop'
              ? onStop(input)
              : null;
    if (out !== null) process.stdout.write(JSON.stringify(out));
  } catch (e) {
    process.stderr.write(`[w-task hook ${event}] ${e instanceof Error ? e.message : String(e)}\n`);
  }
  return 0;
}

function selfPath(): string {
  try {
    return realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return fileURLToPath(import.meta.url);
  }
}

function invokedDirectly(): boolean {
  const argv1 = process.argv[1];
  if (argv1 === undefined) return false;
  try {
    return realpathSync(argv1) === selfPath();
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  const argv = process.argv.slice(2);
  if (argv[0] === 'hook') {
    void runHook(argv[1] ?? '').then((c) => process.exit(c));
  } else {
    process.exit(runCli(argv));
  }
}
