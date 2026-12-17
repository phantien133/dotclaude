---
description: Show the current w-task workflow state (phase, gate, flags, notes, PRs) and a per-phase timing report, without advancing anything.
argument-hint: "[task-slug]"
allowed-tools: Bash, Read
---

# w-status

Read-only. Never advances a phase and never runs `wf next` or `wf done`.

1. Locate the wf CLI (see the `wf` skill; the SessionStart hook prints its path).
2. Run `node "$WF" status`, and `node "$WF" report [<task-slug>]` for the timing table.
   No `.claude/workflow.yaml` → "Run `/w-setup` first."
3. Render:

```
Task:    <task>  — "<title>"
Phase:   <phase> (<phase_title>)    Status: <status>
Gate:    <gate id> — <message, first line>         (when waiting / choosing / blocked)
Flags:   has_ui=<…> figma=<url|none> codegraph=<…> module=<…>
Loop:    acceptance iteration <n>/<max> · check runs <n>

Phases   entered  retries  time   last outcome
<one row per phase from wf report>

Notes (carried to the PR):
  - <notes[]>

PRs:
  <repo> → <target>   <url>
```

4. Close with the next action, taken from the card:
   - `work` → "Run `/w-task` to continue phase <phase>."
   - `wait` / `choose` / `blocked` → show the gate message; the developer acts, then runs `/w-task`.
   - `done` → "Task complete."
   - No active task → list folders in the state root and suggest `/w-task <ref>`.
