# workflow — w-task v4 (harness)

The dotclaude dev workflow as a **state machine with human confirm gates**, executed by
code instead of prose.

```
intake ─▶ context ─▶ questions ─▶ plan ─▶ impact ─▶ ui* ─▶ tdd ─▶ browser* ─▶ commit ─▶ docs* ─▶ acceptance* ─▶ pr
  ✋          ✋           ✋         ✋        ✋       ✋      ✋        ✋          auto       ✋          ✋ / c·p·f      done
✋ = the developer must run /w-task       * = conditional (skipped phases are noted in the PR)
```

| Piece | Role |
|---|---|
| `wf` skill (`bin/wf.mjs`) | The engine: owns `state.yaml`, evaluates each phase, runs checks, decides transitions |
| `w-task` skill | Thin dispatcher: `wf next` → phase prompt (`phases/*.md`) → `wf done` |
| 4 hooks | `UserPromptSubmit` issues the single-use human signal · `PreToolUse` enforces · `SessionStart` injects the current card · `Stop` nudges once |
| helpers | `w-context-load`, `w-impact-analyzer`, `w-adr`, `w-test-stubs`, `w-feature-record`, `w-api-doc`, `w-db-doc`, `w-acceptance-verify`, `w-doc-gate`, `w-codegraph`, `w-document-build-up` |
| commands | `/w-setup`, `/w-status`, `/w-reset`, `/w-pr` |

## What is enforced (not just instructed)

- **Gates**: `wf` confirms, chooses, starts or resets only with a signal written by the
  UserPromptSubmit hook when the developer typed `/w-task` / `/w-reset` in that turn.
- **Checks**: the tdd gate opens only if `typecheck_command`, `lint_command` and
  `test_command` pass when wf runs them. The docs/pr gates run the doc gate from `docs.yaml`.
  The pr phase verifies branch sync and a PR per changed repo.
- **Loops**: the acceptance fix loop is counted by wf (`verify.max_loops`), then hands a
  c/p/f choice to the developer.
- **Safety**: engine files are write-protected, force-push is denied, browser navigation
  is localhost-only during a task, and nothing outside the task folder/docs can be edited
  before the impact gate. Configure under `enforce:`.

## Install

```bash
pnpm install:project workflow --force --symlink     # wires the hooks via settings_patch
# then, in the project:
/w-document-build-up docs/    # optional: standard docs tree + docs.yaml (docs/PROJECT-DOCS.md)
/w-setup                      # writes .claude/workflow.yaml v4
/w-task <issue-url | #N | title>
```

As a plugin, run the `setup-dotclaude-preset-hooks` skill after install to enable the
four `wf-*` hooks. Without the UserPromptSubmit hook no gate can open.

Requirements: Node.js 20+, git. Optional: `gh` or `glab`, chrome-devtools MCP
(browser phase), the official Figma MCP (ui phase, via the `figma` preset), CodeGraph.

Stack presets extend this one: `rails-react`, `nestjs-nextjs`.
