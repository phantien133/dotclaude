# nestjs-nextjs

NestJS API + Next.js frontend, developed on the **w-task v4 harness** (`workflow` preset):
a state machine with human confirm gates, run by the `wf` engine.

```
extends: nestjs  +  nextjs  +  workflow  +  figma        (+ legacy f-* Figma skills)
```

## Upgrading from 0.x

1.0.0 is breaking:
- `.claude/workflow.yaml` moves to **version 4**. `/w-setup` migrates v1–v3 (the engine
  also migrates in memory, so tasks still run).
- Doc paths come from **`docs.yaml`** (docs/PROJECT-DOCS.md). Existing `streaming-docs`-style
  trees keep their files: `/w-setup` writes a `layout: custom` manifest that maps them.
- The four `wf-*` hooks must be wired (the installer does it; plugin users run
  `setup-dotclaude-preset-hooks`). Without them, no gate can open.
- `state.yaml` is now written only by the engine. Tasks started on 0.x should be finished
  on 0.x, or restarted.

## Assumed layout

```
apps/api/        NestJS (+ Prisma, GraphQL/REST, BullMQ)
apps/web/        Next.js (App Router)
docs/docs.yaml   project docs manifest
```

Separate repos/submodules: list each one in `repos[]`.

## Install

```bash
pnpm install:project nestjs-nextjs --force --symlink
/w-document-build-up docs/      # optional
/w-setup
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
  test_command: "pnpm -r test"
  typecheck_command: "pnpm -r typecheck"
  lint_command: "pnpm -r lint"
  src_dirs: [apps/api/src, apps/web/src]
  test_layers: [unit, integration, graphql, bullmq, nextjs]
  dev_server_command: "pnpm --filter web dev"
  dev_server_port: 3000
  codegraph: { enabled: auto, auto_index: true }
verify: { acceptance: true, visual: auto, max_loops: 3, browser_wait_seconds: 180 }
enforce: { localhost_only: true, block_force_push: true, code_edit_lock: true, stop_nudge: true }
pr: { tool: auto, draft: true, template: null }
```

## Example `docs/docs.yaml`

```yaml
version: 1
docs_root: docs
layout: standard
modules:
  - id: "00"
    name: foundation
    code: [apps/api/src/common/**, apps/api/src/config/**, apps/web/src/lib/**]
  - id: "01"
    name: auth
    code: [apps/api/src/modules/auth/**, apps/web/src/app/(auth)/**, apps/web/src/features/auth/**]
    depends_on: ["00"]
```

Prisma model changes should update the module's `data.md`, its sub-ERD, and the master ERD.

## Figma

The official Figma MCP (`figma` preset) is the primary path in the ui phase. The f-*
skills stay installed for projects on the REST `@figma/mcp` server (`/f-setup`). Do not
register both under the MCP server name `figma`.
