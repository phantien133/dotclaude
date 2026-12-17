# Phase: docs  (runs when a docs manifest or docs root is configured)

**Goal:** docs ship with the code. The doc gate is checked by the engine.
**Writes:** module docs, committed separately · **Gate after:** confirm

Resolve paths with `wf config` (`docs` object) and `wf docs paths <docs_manifest>`.

1. **Feature record**: derive `<feature-name>` from intake (a capability, not a ticket ID).
   Ask once if it is ambiguous. `w-feature-record <task> <feature-name>` appends a dated
   decision entry to `<module dir>/features/<feature-name>.md`.
2. **Module README**: update Implementation Status (planned → complete, new deferred items)
   and dependencies.
3. **API**: if `impact.md` has API changes → `w-api-doc <task>`.
4. **Data**: if `impact.md` has database changes → `w-db-doc <task>` (module `data.md`,
   sub-ERD, master ERD).
5. Commit the docs separately from the code:
   `git commit -m "docs(<module>): persist <feature-name> from <task>"`.
6. `wf done docs`. The engine maps the branch's changed files to `docs.yaml` modules and
   requires a doc change in each touched module (plus a master ERD update with any sub-ERD).
   On `retry`, write the missing docs it lists.
