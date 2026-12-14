# Project Documents Standard

How a project using the dotclaude workflow organises its documentation. One manifest
(`docs.yaml`) describes the layout; every workflow skill and the `wf` engine read paths
from it instead of guessing.

Schema: [`presets/schema/docs-manifest.schema.json`](../presets/schema/docs-manifest.schema.json)
(generated from `scripts/wf/docs-manifest.ts`).

---

## 1. Layout (`layout: standard`)

```
<docs_root>/                       default: docs/
├── docs.yaml                      manifest — paths + modules (this standard)
├── README.md                      index: purpose, module table, how to navigate
├── overview/
│   ├── architecture.md            system context, containers, cross-cutting concerns
│   ├── adr/NNNN-<slug>.md         one Architecture Decision Record per file
│   ├── open-questions.md          OQ list — unresolved decisions, with blocker flag
│   └── glossary.md                domain terms
├── modules/NN-<name>/             one folder per module in docs.yaml
│   ├── README.md                  purpose, implementation status, owners, dependencies
│   ├── features/<feature>.md      feature records — decisions + constraints per feature
│   ├── api.md                     endpoints / mutations / events the module exposes
│   └── data.md                    module-owned tables, sub-ERD link
├── database/
│   ├── schema.md                  database-wide conventions
│   └── diagrams/
│       ├── 00-overview-erd.puml   master ERD — must change with any sub-ERD
│       └── NN-<module>-erd.puml   sub-ERDs
└── runbooks/                      optional — operational procedures
```

Workflow task state is **not** documentation. It lives in `workflow.state_root`
(default `.workflow/`, gitignored). Set `state_root` under the docs tree only if
you want each task's record committed with its PR.

## 2. Manifest (`docs.yaml`)

```yaml
# yaml-language-server: $schema=https://phantien133.github.io/dotclaude/schema/docs-manifest.schema.json
version: 1
docs_root: docs                    # relative to the main workspace root
layout: standard                   # standard | custom
modules:
  - id: "01"                       # ordering prefix — foundation first
    name: auth                     # kebab-case; folder = modules/01-auth
    title: Authentication
    code:                          # globs, relative to the module's repo
      - app/controllers/auth/**
      - frontend/src/features/auth/**
    repo: "."                      # repo in workflow.yaml repos[] ("." = main)
    depends_on: []
rules:
  module_docs_follow_code: true    # code change in a module ⇒ doc change in its folder
  master_erd_sync: true            # sub-ERD change ⇒ master ERD change
```

### Custom layout

For an existing tree that does not follow §1, keep the files where they are and map them:

```yaml
version: 1
docs_root: streaming-docs/documents
layout: custom
paths:                             # any subset; the rest keep their standard default
  modules: modules
  architecture: overview/architecture-overview.md
  adr: overview/architecture-overview.md   # a single ADR table is allowed in custom layouts
  oq: overview/open-questions.md
  master_erd: database/diagrams/00-database-overview-erd.puml   # null disables the ERD rule
module_files:                      # per-module file names
  api: api.md
modules: [...]
```

`layout: standard` rejects `paths` overrides, so a standard tree is always the same shape.

### Multi-repo

One `docs.yaml` in the main workspace covers every repo. Modules whose code lives in a
submodule set `repo: <submodule path>`. Docs always live in the main workspace, so a
submodule change is satisfied by a doc change in the superproject's PR.

## 3. Lifecycle — who writes what

| File | Created by | Updated by (w-task phase) |
|---|---|---|
| `docs.yaml`, skeleton | `/w-document-build-up` (once) or by hand | when modules are added — edit by hand |
| `modules/NN-x/README.md` | build-up | `docs` — implementation status |
| `features/<f>.md` | `w-feature-record` | `docs`, re-synced after each acceptance fix |
| `api.md` | `w-api-doc` | `docs` |
| `data.md`, ERDs | `w-db-doc` | `docs` |
| `overview/adr/NNNN-*.md` | `w-adr` | `impact` (new decision) |
| `open-questions.md` | build-up | `context` reads blockers; anyone appends |

`wf gate docs` enforces `rules` on the branch diff before a PR opens (w-task `docs` and
`pr` phases). A violation sends the task back to the `docs` phase.

## 4. Conventions

- File and folder names are kebab-case. Module folders are `NN-<name>`, and ADRs are `NNNN-<slug>.md`.
- Each doc opens with a single `# Title` line, then a one-paragraph purpose.
- Feature records are append-only decision logs. Never rewrite history; add a dated entry.
- ADR status values: `proposed | accepted | superseded by NNNN | deprecated`.
- OQ entries: `OQ-NNN`, owner, `blocker: yes|no`, status. Resolved OQs link the ADR or
  feature record that closed them.
- Diagrams are PlantUML (`.puml`) committed as source. Rendered images are not committed.

## 5. Adopting

| Situation | Do |
|---|---|
| New project | `/w-document-build-up docs/` → review the skeleton → `/w-setup` |
| Existing structured tree | Write `docs.yaml` with `layout: custom` mapping the current paths |
| No docs wanted | Omit `docs.yaml` and leave `workflow.docs_manifest: null`. w-task skips the `docs` phase and the doc gate |

Templates for every file above live in
`claudekit/dotclaude/workflow/skills/w-document-build-up/templates/`.
