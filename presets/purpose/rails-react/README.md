# rails-react

A Rails API and a React SPA, developed on the **w-task v4 harness** (`workflow` preset):
a state machine with human confirm gates, run by the `wf` engine.

```
extends: rails  +  react  +  workflow  +  figma
```

## Assumed layout

```
app/ config/ db/ spec/        Rails (API mode or full), RSpec
frontend/                     Vite + React + TypeScript (Vitest, Playwright)
docs/docs.yaml                project docs manifest (docs/PROJECT-DOCS.md)
```

If the frontend is a separate repo, add it as a submodule and list it in `repos[]`.

## Install

```bash
pnpm install:project rails-react --force --symlink
/w-document-build-up docs/      # optional: docs tree + docs.yaml
/w-setup                        # accept or edit the defaults below
/w-task <issue>
```

## Defaults for `.claude/workflow.yaml`

```yaml
version: 4
repos:
  - { path: ".", default_branch: main, remote: origin }
issue_tracker: { type: github }
workflow:
  state_root: .workflow
  docs_manifest: docs/docs.yaml
project:
  test_command: "bundle exec rspec && npm --prefix frontend run test -- --run"
  typecheck_command: "npm --prefix frontend run typecheck"
  lint_command: "bundle exec rubocop && npm --prefix frontend run lint"
  src_dirs: [app, lib, frontend/src]
  test_layers: [model, request, job, component, e2e]
  dev_server_command: "bin/dev"          # foreman: rails s -p 3000 + vite
  dev_server_port: 5173                  # the SPA; the API answers on 3000
  codegraph: { enabled: auto, auto_index: true }
verify: { acceptance: true, visual: auto, max_loops: 3, browser_wait_seconds: 180 }
enforce: { localhost_only: true, block_force_push: true, code_edit_lock: true, stop_nudge: true }
pr: { tool: auto, draft: true, template: null }
```

The tdd gate runs these commands itself and opens only when all pass. Adjust them to
your scripts (`bin/rails test` for Minitest, `pnpm` instead of `npm`).

## Example `docs/docs.yaml`

```yaml
version: 1
docs_root: docs
layout: standard
modules:
  - id: "00"
    name: foundation
    code: [config/**, app/controllers/application_controller.rb, frontend/src/app/**, frontend/src/lib/**]
  - id: "01"
    name: auth
    code: [app/controllers/auth/**, app/models/user.rb, app/models/session.rb, frontend/src/features/auth/**]
    depends_on: ["00"]
  - id: "02"
    name: billing
    code: [app/models/billing/**, app/controllers/billing/**, app/jobs/billing/**, frontend/src/features/billing/**]
    depends_on: ["01"]
```

A change under a module's globs, backend or frontend, requires a doc change in
`docs/modules/<id>-<name>/` before the PR can open. Migrations should update the
module's `data.md` and sub-ERD; the master ERD must follow.

## Stack notes for the phases

- **impact**: list migrations, serializers/JSON shapes and the React API client together.
  A response-shape change is one decision.
- **tdd**: request specs for every endpoint touched; component tests in `frontend/`;
  Playwright only for flows named in the acceptance criteria.
- **browser**: `bin/dev` must serve the SPA on `dev_server_port`. Navigation stays on localhost.
- **docs**: API changes go to `docs/modules/<NN>-<module>/api.md` (`w-api-doc`).
