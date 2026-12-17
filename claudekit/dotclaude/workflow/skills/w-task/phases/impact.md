# Phase: impact

**Goal:** the blast radius and design, agreed before implementation.
**Writes:** `impact.md` (+ ADR files when a decision is made) · **Gate after:** confirm

1. With `flags.codegraph` `ready`/`stale`: for each symbol `plan.md` changes, run
   `codegraph impact "<symbol>" --depth 2 --json` and `codegraph callers "<symbol>" --json`.
   The graph's file set is authoritative for § Affected Files.
2. Invoke `w-impact-analyzer <task>` (pass the graph file set). It writes `impact.md`:
   Affected Files · Dependencies · Risks · Sequence Diagram, and DB / API / async /
   cache / cross-cutting sections when relevant.
3. A non-trivial architectural decision (schema change across >2 tables, new cross-module
   contract, new infrastructure) → `w-adr <task> "<decision title>"`. ADR files are under
   the docs root, so editing them is allowed in this phase.
4. `wf done impact`. Show the message plus:
   "Challenge the sequence diagram and the affected files now. This is the last
   checkpoint before code."
