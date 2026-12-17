# Phase: intake

**Goal:** capture what is being built, before touching any code.
**Writes:** `intake.md` · **Gate after:** confirm (the developer answers the intake questions)

1. Fetch the ticket for `ref` (from the `wf task init` card / `state.yaml.ref`), using
   `issue_tracker.type` from `wf config`:
   - **github**: `gh issue view <N> --json title,body` (URL → extract N).
   - **gitlab**: `glab issue view <N>`.
   - **plane** with MCP: `mcp__plane__workitem` retrieve by identifier.
   - **jira / linear / plane without MCP**: ask the developer to paste the description.
   - **none** or a free title: use the title as-is.
   If the fetch fails, continue with the reference as the title.
2. Write `intake.md` in `task_dir`:
   ```markdown
   # Intake — <title>

   ## Source
   - Input: <URL / identifier / "free title">
   - Issue ID: <ID or n/a>
   - Fetched: <yes / no>

   ## Description
   <ticket body verbatim, or "— not provided —">

   ## Acceptance criteria
   <as listed in the ticket; "— none listed —" otherwise>
   ```
   Keep the ticket text verbatim. Phase `acceptance` traces requirements back to it.
3. `wf done intake`. The engine detects UI scope and any Figma URL from `intake.md` and
   builds the confirm questions. Show its `message` and stop.
