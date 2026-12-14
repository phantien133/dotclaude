---
description: Run a full feature task on the w-task v4 harness — a state machine with human confirm gates (intake → context → questions → plan → impact → UI → TDD → browser → commit → docs → acceptance → PR). The wf engine owns state and decides every transition from artefacts and deterministic checks; hooks enforce the gates. Reads .claude/workflow.yaml (v4).
argument-hint: <issue-url | #N | title>  ·  continue  ·  <choice key>
allowed-tools: Bash, Read, Write, Edit, Skill, Agent
---

# w-task (v4 — harness)

A state machine with explicit gates. **You do the phase work; `wf` decides transitions.**
You never edit `state.yaml`, never declare a gate passed, and never advance a phase
because the conversation "feels done".

## Per invocation

1. Locate the CLI. The SessionStart hook prints `wf CLI: node "<path>"`. Otherwise:
   ```bash
   WF=$(ls .claude/skills/wf/bin/wf.mjs ~/.claude/skills/wf/bin/wf.mjs 2>/dev/null | head -1)
   [ -z "$WF" ] && WF=$(find ~/.claude/plugins -path '*/skills/wf/bin/wf.mjs' 2>/dev/null | head -1)
   ```
   No CLI, or `wf` says there is no `.claude/workflow.yaml` → "Run `/w-setup` first." Stop.
2. Run `node "$WF" next` and act on the card's `action`:

| `action` | What you do |
|---|---|
| `start` | Resolve `ref` (issue title + ID), then `wf task init --title "<title>" [--id <ID>]` and follow the returned card |
| `work` | Read the file at `prompt` and do that phase. Produce `outputs` in `task_dir`, then `wf done <phase>` |
| `wait` | **Stop.** Show `message` (and `hint` if present). The developer continues with `/w-task` |
| `choose` | **Stop.** Show `message` and `choices`. The developer replies `/w-task <key>` |
| `blocked` | **Stop.** Show `message` |
| `ask_ref` | Ask for an issue URL, `#N` or a title |
| `done` | Reprint `prs`. Nothing else to do |

3. After every `wf done`, act on the card it returns in the same way:
   - `work` with `retry: true` → same phase. Fix exactly what `reason` says, then run `wf done` again.
   - `work` for a new phase → an automatic transition (no human gate). Continue with that phase.
   - `wait` / `choose` / `done` → show it and **stop the turn**.

## Gate rules (enforced, not advisory)

- A gate opens only when the developer types `/w-task` (or `/w-task <key>` at a choice)
  **in that turn**. The UserPromptSubmit hook turns that into a single-use signal that
  `wf next` consumes. Calling this skill yourself does not create a signal.
- While a gate is open the developer can chat, ask questions and request edits. Answer
  and make the edits (artefacts, or code in code phases), but do not run `wf done` for a
  phase that is not `working`. `wf` refuses it (exit 2).
- `/w-task <something that is not continue or a choice key>` at a gate is a question:
  `wf next` returns the same gate with a `hint`. Answer, and stay.
- Before the impact gate is approved, edits outside the task folder, docs root and
  `.claude/` are denied. Force-push is denied. Browser navigation is localhost-only.
- Stuck and need the developer mid-phase → `wf block --reason "<what you need>"`, then stop.
- Facts the developer gives you (UI scope, design URL) → `wf flag set …`, not prose.
- Exit code 2 from `wf` is a closed gate or a missing human signal. Show it; never work around it.

## Phases

| Phase | Prompt | Gate after | Engine checks |
|---|---|---|---|
| intake | `phases/intake.md` | confirm | UI / Figma detection from intake.md |
| context | `phases/context.md` | confirm | — |
| questions | `phases/questions.md` | confirm | — |
| plan | `phases/plan.md` | confirm | — |
| impact | `phases/impact.md` | confirm | — |
| ui *(has_ui)* | `phases/ui.md` | confirm / held for assets | `ui.json`: assets, parity |
| tdd | `phases/tdd.md` | confirm | runs typecheck, lint, tests itself |
| browser *(UI + dev server)* | `phases/browser.md` | confirm / w-s choice | `browser.json` verdict |
| commit | `phases/commit.md` | auto | clean tree, not on a default branch |
| docs *(docs configured)* | `phases/docs.md` | confirm | doc gate from `docs.yaml` |
| acceptance | `phases/acceptance.md` | confirm / c-p-f choice | `acceptance.json`, bounded fix loop |
| pr | `phases/pr.md` | terminal | branch sync, doc gate, a PR per changed repo, finalize |

Skipped phases (conditions in *italics*) are recorded by the engine as notes that reach
the PR description. The full CLI reference is in the `wf` skill.

## Helper skills by phase

context: `w-codegraph`, `w-context-load`, `w-oq-check`, `figma-context-extractor` / `f-extract`
· impact: `w-impact-analyzer`, `w-adr` · ui: `figma-*` agents, `figma-implement-design`,
`f-implement`, `figma-verify-parity` · tdd: `w-test-stubs`, `tdd-guide`, `tdd-workflow`,
`w-checkpoint`, language reviewers · docs: `w-feature-record`, `w-api-doc`, `w-db-doc`
· acceptance: `w-acceptance-verify` · pr: `w-pr`.

Related commands: `/w-status` (`wf status` + `wf report`), `/w-reset` (rewind or abandon;
needs the developer), `/w-setup` (writes workflow.yaml v4 and wires the hooks).
