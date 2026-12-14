# Phase: ui  (runs only when `flags.has_ui` is true)

**Goal:** UI implemented from the real design, with assets and parity checked.
**Writes:** UI code, `ui.md`, `ui.json` · **Gate after:** confirm (or held for assets)

`ui.json` (parsed by the engine, so keep it exact):
```json
{ "assets_pending": ["<file the developer must export>", "..."], "parity": "PASS | FAIL | NOT_RUN", "reason": "<why NOT_RUN / what failed>" }
```

1. **Extract** (reuse `figma-spec.md` / `figma-snapshot.md` from context when present):
   - Official Figma MCP: `figma-context-extractor` (if needed), then in parallel
     `figma-asset-fetcher` → `figma-assets.md` and `figma-design-system-mapper` → `figma-mapping.md`.
     Resolve the extractor's gaps and the mapper's "No equivalent" items with the
     developer before coding. A gap is a question, not a guess.
   - REST only: `f-extract <figma_url> --task <task>`. Note that parity is limited.
   - No design data (`figma_url` null or no MCP): say so plainly and implement from `plan.md`.
2. **Implement**: official → `figma-implement-design` with spec + assets + mapping +
   `plan.md`. Legacy/none → `f-implement [<snapshot>] --plan <task_dir>/plan.md`.
   Follow the figma-fidelity rules: real exported assets, exact values, reuse existing
   components. Unresolved assets are marked `TODO(figma-asset): <node-id>`, never drawn.
3. **Assets**: anything still unexported goes in `ui.json.assets_pending`, with a
   target path in `ui.md`. The engine then holds this phase until the developer drops the
   files in and runs `/w-task`. On re-entry, wire up what arrived and re-list what is missing.
4. **Parity**: if a dev server is configured, acquire the browser first
   (`wf lock acquire browser --ttl 900`), run `figma-verify-parity` per screen, then
   `wf lock release browser`. Record `PASS` or `FAIL`. With no dev server or no design,
   record `NOT_RUN` + reason (it ships in the PR). Never mark a FAIL as passing. Only a
   fresh PASS closes it.
5. Write `ui.md` (screens, assets, parity summary) and `ui.json`. `wf done ui`.
