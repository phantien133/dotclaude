---
name: wf
description: Reference for the wf workflow engine CLI (bundled at bin/wf.mjs) that runs the w-task v4 state machine — phase transitions, human confirm gates, deterministic checks (tests, doc gate, git sync), resource locks and the task event log. Use when /w-task, /w-status, /w-reset or a w-* helper tells you to run a `wf` command, or to inspect a task's state. Never edit state.yaml by hand; wf is its only writer.
---

# wf — w-task workflow engine

`wf` owns the w-task state machine. The model does the phase work and writes the
artefacts. `wf` decides every transition and never trusts the model's prose.

## Locating the CLI

The SessionStart hook prints the absolute path (`[w-task] wf CLI: node "<path>"`).
If you don't have it, resolve it in the same Bash call that uses it:

```bash
WF=$(ls .claude/skills/wf/bin/wf.mjs ~/.claude/skills/wf/bin/wf.mjs 2>/dev/null | head -1)
[ -z "$WF" ] && WF=$(find ~/.claude/plugins -path '*/skills/wf/bin/wf.mjs' 2>/dev/null | head -1)
node "$WF" status
```

Every command prints JSON. Exit codes: `0` ok · `1` error · `2` refused, meaning a gate
is closed or the developer's signal is missing. A refusal is not something to work
around: show it and stop.

## Commands

| Command | Purpose |
|---|---|
| `wf next` | Consume the developer's `/w-task` signal (if any) and return the next card |
| `wf task init --title T [--id ID] [--worktree]` | Start a task. Needs `/w-task <ref>` from the developer in this turn |
| `wf done [<phase>]` | Evaluate the current phase: artefacts, checks, gates. Then transition |
| `wf flag set <has_ui\|figma_url\|codegraph> <value>` | Record facts the developer gave (UI scope, design URL) |
| `wf pr add --repo <path> --url <url> [--target <branch>]` | Record an opened PR (pr phase only) |
| `wf block --reason "<text>"` | Hand the task to the developer when you are stuck |
| `wf reset --to <phase>` / `wf reset --abandon` | Only after the developer ran `/w-reset` |
| `wf status` / `wf report [<task>]` / `wf config` | Inspect |
| `wf gate docs` / `wf gate checks` | Run the doc gate or the project checks without transitioning |
| `wf lock acquire\|release\|status <resource> [--ttl s]` | Lease shared resources: `browser`, `port:<n>` |
| `wf docs validate\|paths [<docs.yaml>]` | Validate a docs manifest / print resolved doc paths |

## Cards (`wf next`, `wf done`)

| `action` | Do |
|---|---|
| `work` | Read `prompt` (the phase instructions), produce `outputs` in `task_dir`, then `wf done <phase>`. If `retry: true`, fix what `reason` says and run `wf done` again |
| `wait` | **Stop.** Show `message`. The developer continues with `/w-task` |
| `choose` | **Stop.** Show `message` + `choices`. The developer replies `/w-task <key>` |
| `blocked` | **Stop.** Show `message` |
| `start` | Resolve the issue `ref`, then `wf task init` |
| `ask_ref` | Ask for an issue URL / #N / title |
| `done` | Reprint `prs`. Change nothing |

## Rules enforced by hooks

- `state.yaml`, `events.jsonl`, `current` and `.signal.json` are engine-owned. Writes are denied.
- Human gates: a confirmation exists only when the developer typed `/w-task` in that
  turn (UserPromptSubmit hook → single-use signal). Invoking the w-task skill yourself
  does not create one.
- Before the impact gate is approved, Write/Edit outside the task folder, docs root
  and `.claude/` is denied.
- `git push --force*`, `-f`, `+refspec` and `--mirror` are denied.
- While a task is active, browser MCP navigation is limited to localhost.
- Stop: a phase left without `wf done` / `wf block` gets one reminder.

All rules can be relaxed per project under `enforce:` in `.claude/workflow.yaml`.
