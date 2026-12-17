# Phase: context

**Goal:** load just enough of the codebase and the docs to plan well.
**Writes:** `context.md` · **Gate after:** confirm

1. **Apply the developer's answers from the intake gate** (they are in the chat):
   - UI involved / not involved → `wf flag set has_ui true|false`
   - Figma URL given or corrected → `wf flag set figma_url <url>`. "No Figma" → `wf flag set figma_url null`
   - Corrections to title or description → edit `intake.md` (add a `## Corrections` section).
2. **CodeGraph** (if `project.codegraph.enabled` is not false): invoke `w-codegraph detect`,
   record the result with `wf flag set codegraph <ready|stale|not-indexed|unavailable|disabled>`.
   If it is `ready`/`stale`, run `w-codegraph sync`, then
   `w-codegraph context "<title> — <one-line description>"`. Use its output as the file
   inventory. Read a file directly only when the graph did not surface what you need.
3. **Module-aware docs** (when `wf config` shows a `docs_manifest`): invoke
   `w-context-load <task>`. It reads the touched modules' READMEs and feature records,
   runs `w-oq-check` and writes the module sections of `context.md`.
   If `w-oq-check` reports a blocker OQ: `wf block --reason "OQ-<n>: <question>"` and stop.
4. **Without docs**: `git ls-files | head -300`, `git grep -l` for 3–5 keywords, read the
   top 3–5 files (scope to `project.src_dirs` when set).
5. **Design pre-fetch** (only when `flags.has_ui` is true and `flags.figma_url` is set):
   - Figma MCP with `get_design_context` available → spawn `figma-context-extractor` with the URL,
     output `figma-spec.md` (+ `figma-screens/`) in `task_dir`.
   - Only the REST `@figma/mcp` → `f-extract <figma_url> --task <task>` → `figma-snapshot.md`.
   - Neither → note it in `context.md`. The ui phase retries.
6. Write `context.md`: Task Summary · Relevant Files · Patterns Observed · Available
   Utilities · Previous Feature Decisions · Known Constraints · Suggested Approach.
7. `wf done context`.
