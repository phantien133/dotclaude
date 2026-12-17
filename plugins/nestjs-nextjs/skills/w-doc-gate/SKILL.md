---
description: Pre-PR doc gate — verify that every module touched on the current branch ships a matching doc change (module folder from docs.yaml) and that any sub-ERD change comes with a master ERD update. Thin wrapper over `wf gate docs`, the same check the w-task v4 docs and pr phases enforce. Use standalone before opening a PR, or when /w-pr is run outside w-task.
argument-hint: "[<task-slug>]"
allowed-tools: Bash, Read
---

# w-doc-gate

**Invariant:** code that touches a module ships with that module's docs, in the same
branch. There is no post-merge sync.

The check is deterministic and lives in the `wf` engine (`scripts/wf/docs-manifest.ts`
→ `evaluateDocGate`). This skill only runs it and explains the result.

## Run

```bash
node "$WF" gate docs        # $WF: see the wf skill for locating the CLI
```

| Exit | Meaning | Do |
|---|---|---|
| `0` | pass, or `skipped` (no docs manifest / docs root) | Report the touched modules and continue |
| `2` | violations | Print each `violations[].message` with its `required` path and `triggered_by` files; block the PR |
| `1` | error (no config, invalid docs.yaml) | Report it; fix the config |

## How the gate decides

- Changed files = `git diff --name-only <merge-base with remote/default>...HEAD`, per repo in
  `workflow.yaml repos[]` (the task state folder is ignored).
- Each changed file is mapped to modules via `docs.yaml` `modules[].code` globs (per `repo`).
- `module_docs_follow_code`: each touched module needs at least one changed file under its
  doc folder (`<modules>/<id>-<name>/`, or `modules[].docs`) in the main workspace.
- `master_erd_sync`: a changed `*.puml` under the diagrams folder requires the master ERD
  (`paths.master_erd`) to change too.
- No `docs.yaml` but a legacy `workflow.docs_root`: any code change needs some change under
  the docs root.

Rules are configured in `docs.yaml` → `rules` (see docs/PROJECT-DOCS.md).
