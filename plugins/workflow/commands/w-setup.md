---
description: One-time setup wizard that creates .claude/workflow.yaml (v4) — the project config consumed by the wf engine, w-task, w-fix and all workflow skills — and checks that the w-task harness hooks are wired. Spawns code-explorer to survey project structure before asking questions, so suggestions are accurate. Run once per project before using any workflow skill.
argument-hint: [--reset]
allowed-tools: Bash, Read, Write, Agent
---

# w-setup

Interactive wizard that writes `.claude/workflow.yaml`.
All workflow skills (`w-task`, `w-fix`, `w-status`, etc.) read this file.

**First run:** surveys the project, then walks through setup interactively.
**`--reset`:** shows existing config and reconfigures selected sections.

---

## Step 0 — Check existing config & version

```bash
cat .claude/workflow.yaml 2>/dev/null
```

This wizard writes config schema **`CURRENT_VERSION = 4`** (w-task v4 harness). Read the existing
file's `version:` field (treat a missing `version:` as `1`) and branch:

- **File missing + no `--reset`:** proceed to Step 1 (fresh setup).

- **File exists, `version == 4`, no `--reset`:** display current config and say:
  > Config already exists (version 4). Run `/w-setup --reset` to reconfigure, or `/w-task <title>` to start a task.
  Stop here.

- **File exists, `version < 4` (or no `version:`), no `--reset`:** an older config
  was detected → **offer auto-migration** (do NOT silently overwrite, do NOT force a
  full re-interview). See **Step 0a — Migrate** below.

- **File exists, `version > 4`:** the config is newer than this wizard. Say:
  > ⚠️ workflow.yaml is version `<N>`, but this `/w-setup` only understands version 4.
  > Update the workflow plugin before reconfiguring, or edit the file by hand.
  Stop here — do not rewrite.

- **`--reset` flag (any version):** display current config, proceed to Step 1
  (existing values shown as defaults). A `--reset` run also upgrades the file to
  version 4 on write.

---

## Step 0a — Migrate older config (auto, with confirm)

*Only when an existing file has `version < 4`.*

Migration is **add-only**: every existing value is preserved verbatim, and each
version's additions are applied in order. No re-interview.

| Target | Adds |
|---|---|
| v2 | top-level `repos:` — per-repo default branch (Step 7a) |
| v3 | `project.codegraph.*` — CodeGraph fast path (Step 5a)<br>`verify.*` — Phase 5b acceptance verification (Step 5b) |
| v4 | `workflow.docs_manifest` (docs.yaml), `enforce.*`, `pr.tool`, `verify.check_timeout_seconds`; drops `project.module_glob`, `project.schema_paths`, `codegraph.sync_phases`, `pr.default_branch` |

Run the blocks in order: v1→v2, v2→v3, then v3→v4. A file already at 3 skips straight
to v3→v4. (The `wf` engine also migrates v1–v3 **in memory**, so w-task runs before you
migrate. Writing the file removes the notice and enables the doc gate.)

### v3 → v4 additions

1. **Docs manifest.** Look for `docs.yaml` under the configured `docs_root`, then `docs/`:
   - found → `workflow.docs_manifest: <path>`; validate with `node "$WF" docs validate <path>`.
   - not found but v3 doc fields are set → offer to **write a `layout: custom` docs.yaml**
     mapping those paths (`module_docs_root` → `paths.modules`, `db_docs_root` →
     `paths.database`, `diagrams_root` → `paths.diagrams`, `master_erd_path` →
     `paths.master_erd`, `oq_docs_path` → `paths.oq`, `adr_docs_path` → `paths.adr`),
     with one `modules[]` entry per existing `<NN>-<name>` folder. Ask the developer for
     each module's code globs, seeding them from `project.module_glob`. Nothing is moved.
   - neither → `docs_manifest: null`. Suggest `/w-document-build-up` to create a standard tree.
   Keep the v3 doc fields as they are. Helper skills still read them through `wf config`.
2. **Enforcement** (defaults shown — all on):
   ```
   enforce.localhost_only:   true   browser MCP may only open localhost during a task
   enforce.block_force_push: true   deny git push --force / -f / +refspec
   enforce.code_edit_lock:   true   no edits outside the task folder + docs before the impact gate
   enforce.stop_nudge:       true   one reminder when a phase is left without `wf done`
   ```
3. **PR tool**: `pr.tool: auto` (gh for github.com remotes, glab otherwise).
4. Remove `project.module_glob`, `project.schema_paths`, `project.codegraph.sync_phases`
   and `pr.default_branch` (now `repos[]`). Show the card, then **Y / e / n** as in the other blocks.
5. **Hooks** — see Step 8b.

### v2 → v3 additions

1. **Probe for CodeGraph:**
   ```bash
   command -v codegraph >/dev/null 2>&1 && echo binary
   test -d .codegraph && echo indexed
   ```
   - binary + index → `enabled: auto`, `auto_index: true`
   - binary, no index → `enabled: auto`, `auto_index: true` (w-task asks once, per task)
   - no binary → still write `enabled: auto` — the block costs nothing and starts
     working the day the binary is installed.

2. **Show the v3 card:**
   ```
   Detected workflow.yaml version: <N> (current: 3)

   Will ADD:
     + version: 3
     + project.codegraph:      enabled: auto   auto_index: true
         CodeGraph: <found, indexed | found, not indexed | not installed>
         Phases 0b / 2 / 4 query the graph instead of grepping — falls back on its own.
     + verify:                 acceptance: true   visual: auto   max_loops: 3
                               browser_wait_seconds: 180
         Adds Phase 5b: every ticket requirement traced to evidence, UI compared
         against the Figma export, findings fixed in at most 3 committed iterations.

   All existing settings are preserved.

   Migrate now? [Y]es / [e]dit a value / [n]o (keep as-is): ___
   ```

3. **Y / Enter** → write the upgraded file with `version: 3` plus both blocks.
   **e** → ask which value to change, set it, re-show the card.
   **n** → leave untouched. w-task still runs; it prints a one-line notice that
   codegraph and acceptance verification are off until the file is migrated.

### v1 → v2 additions

The addition in v2 is the top-level **`repos:`** list (per-repo default branch —
see Step 7a).

1. **Detect repos / submodules** of the project:
   ```bash
   git submodule status 2>/dev/null            # lists submodule paths, if any
   cat .gitmodules 2>/dev/null | grep 'path =' # fallback enumeration
   ```
   For each repo (the main workspace `.` plus every submodule path), resolve its
   default branch:
   ```bash
   git -C <path> symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##'
   ```
   - Main workspace `.` → default branch = old `pr.default_branch` if set, else the
     `symbolic-ref` result, else `main`.
   - Each submodule → its own `symbolic-ref` result. If it can't be resolved, leave
     it blank and flag it for the developer to fill in the confirm card.

2. **Show the migration card** — only the additions, existing values are kept verbatim:
   ```
   Detected workflow.yaml version: <N> (current: 2)

   Will ADD:
     + version: 2
     + repos:
         - path: "."         default_branch: <derived>   remote: origin
         - path: apps/api    default_branch: <derived>   remote: origin   (submodule)
       (2 git submodule(s) detected; main workspace + submodules listed above)

   All existing settings (issue_tracker, workflow.*, project.*, pr.*) are preserved.
   Any default_branch shown as "<?>" could not be auto-detected — edit before accepting.

   Migrate now? [Y]es / [e]dit a branch / [n]o (keep as-is): ___
   ```

3. **Y / Enter** → write the upgraded file (Step 8) with `version: 2` + the derived
   `repos:` list, every other field copied unchanged. Print a one-line confirmation
   and stop (no need to walk Steps 1–7).
   **e** → ask which repo's `default_branch` to change, set it, re-show the card.
   **n** → leave the file untouched, stop.

If the project has **no** submodules, `repos:` is a single entry
`[{path: ".", default_branch: <derived>, remote: origin}]` — migration is still
applied so the file reaches version 2 and gains the explicit `repos:` list.

---

## Step 1 — Project Survey (code-explorer)

Before asking any questions, spawn the `code-explorer` agent to survey the project.
Use its findings to pre-fill all suggestions in Steps 2–7.

**Agent brief:**

> Survey this project's configuration and structure to inform a workflow setup wizard.
> Focus on the following — do NOT analyse business logic or feature code:
>
> 1. **Root layout**: list top-level dirs and files. Identify if this is a monorepo
>    (multiple `package.json`/`go.mod`/`pyproject.toml`, workspaces config, etc.).
>    List all source root directories (e.g. `src/`, `packages/`, `apps/`, `services/`).
>
> 2. **Language & runtime**: detect primary language(s) from config files
>    (`package.json` → Node/TS, `pyproject.toml`/`setup.py` → Python,
>    `go.mod` → Go, `Cargo.toml` → Rust, `pom.xml`/`build.gradle` → JVM).
>
> 3. **Test setup**: find test config files (`jest.config.*`, `vitest.config.*`,
>    `pytest.ini`, `pyproject.toml [tool.pytest]`, `go.mod` → `go test`,
>    `Cargo.toml` → `cargo test`). Read `package.json scripts` if present.
>    Determine the exact test command to run.
>
> 4. **Typecheck setup**: look for `tsconfig.json` (→ `npx tsc --noEmit`),
>    `mypy.ini`/`pyproject.toml [tool.mypy]` (→ `mypy .`), or equivalent.
>
> 5. **Lint setup**: look for `.eslintrc*`, `eslint.config.*` (→ `npx eslint .`),
>    `ruff.toml`/`pyproject.toml [tool.ruff]` (→ `ruff check .`),
>    `.golangci.yml` (→ `golangci-lint run`), `clippy` (→ `cargo clippy`).
>
> 6. **CI scripts**: read `.github/workflows/*.yml` (first 2 files only).
>    Extract the exact test, lint, and typecheck commands used in CI —
>    these are the most reliable source of truth.
>
> 7. **Docs structure**: check if `docs/`, `documentation/`, `wiki/`,
>    `streaming-docs/`, or `*-docs/` exists. For each candidate, probe for the
>    **streaming-docs convention** — does it have a `documents/` AND `workflow/`
>    subdir side-by-side? If yes, classify as `streaming-docs-convention` and
>    return the parent (the `<docs_root>`). If only `documents/` exists, still
>    classify as `streaming-docs-convention` (workflow/ will be created). If
>    neither, classify as `flat-layout`. Also probe for these sub-paths and
>    report which exist:
>    - `<docs_root>/documents/modules/`
>    - `<docs_root>/documents/database/`
>    - `<docs_root>/documents/database/diagrams/`
>    - `<docs_root>/documents/database/diagrams/00-database-overview-erd.puml`
>    - `<docs_root>/documents/overview/open-questions.md`
>    - `<docs_root>/documents/overview/architecture-overview.md`
>    - `<docs_root>/workflow/`
>
> 8. **Git**: run `git remote get-url origin` and `git branch -r | head -5`
>    to identify the remote host and default branch. Also enumerate submodules and
>    each repo's own default branch — a superproject may mix `main` and `master`:
>    ```bash
>    git submodule status 2>/dev/null
>    # main workspace + each submodule path:
>    git -C <path> symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##'
>    ```
>    Report a `repos` list: one entry per repo `{path, default_branch, remote}`
>    where `path: "."` is the main workspace. If there are no submodules, report a
>    single `.` entry.
>
> 9. **Schema files**: probe for `prisma/schema.prisma`,
>    `<api-dir>/prisma/schema.prisma`, `*.graphql` files under source dirs.
>    Report exact path(s) found.
>
> 10. **Module convention**: probe for `<api-dir>/src/modules/*/`,
>     `src/modules/*/`, `apps/*/`, `packages/*/`, `services/*/`,
>     `src/features/*/`. Report the pattern with the most matching subdirs
>     that each contain at least one `.ts`/`.js`/`.py`/`.go` source file.
>
> Output a structured report with these exact sections:
> - **Monorepo**: yes/no + workspace dirs if yes
> - **Language(s)**: list
> - **Source dirs**: list of paths
> - **Test command**: exact string, or "none detected"
> - **Typecheck command**: exact string, or "none detected"
> - **Lint command**: exact string, or "none detected"
> - **CI commands**: test / typecheck / lint extracted from CI, or "not found"
> - **Docs root**: path, or "none"
> - **Docs convention**: `streaming-docs-convention` | `flat-layout` | `none`
> - **Docs sub-paths present**: list of which sub-paths from item 7 exist
> - **Git remote host**: github / gitlab / bitbucket / other
> - **Default branch**: main / master / other (main workspace)
> - **Repos**: list of `{path, default_branch, remote}` — main workspace `.` plus
>   any submodules, each with its own default branch (may differ — `main` vs `master`)
> - **Schema paths**: prisma / graphql paths found, or "none"
> - **Module glob**: pattern with the most subdirs containing source files
> - **Notes**: anything unusual

Store the agent's full report as `survey` for use in all subsequent steps.

---

## Step 2 — Issue tracker

Use `survey.git_remote_host` to suggest a default:
- `github.com` → suggest `github`
- other → suggest `none`

Display survey finding:
```
Detected git remote: <host> → suggesting <tracker>
```

Ask:
```
Which issue tracker does this project use?
  1) GitHub Issues  (fetch via gh CLI)
  2) Plane          (pm.*.* URL)
  3) Jira           (*.atlassian.net)
  4) Linear         (linear.app)
  5) None           (always use free text)

Enter number [<suggested>]:
```

---

## Step 3 — Issue tracker details

**github:** No further questions.

**plane:**
```
Plane workspace URL (e.g. https://pm.example.com): ___
Workspace slug: ___
Project identifier prefix (e.g. MYPROJ): ___
Are Plane MCP tools configured in this Claude Code session? (y/n) [n]: ___
```

**jira:**
```
Jira base URL (e.g. https://company.atlassian.net): ___
Project key (e.g. PROJ): ___
API token env var name [JIRA_TOKEN]: ___
```

**linear:**
```
Linear workspace URL: ___
Team ID or key: ___
API token env var name [LINEAR_TOKEN]: ___
```

**none:** skip to Step 4.

---

## Step 4 — Docs manifest + state root

w-task v4 reads every doc path from one manifest, `docs.yaml`
(docs/PROJECT-DOCS.md in the dotclaude repo).

1. **Find a manifest:** `survey.docs_root/docs.yaml`, then `docs/docs.yaml`.
   - Found → validate (`node "$WF" docs validate <path>`) and set `workflow.docs_manifest`.
     Show `node "$WF" docs paths <path>` in the confirm card.
   - A structured tree exists but has no manifest → write a `layout: custom` docs.yaml that
     maps the existing paths (see the v3 → v4 block) and confirm module code globs with the developer.
   - No docs at all → offer `/w-document-build-up docs/` (creates a standard tree + manifest)
     or `docs_manifest: null` (w-task skips the docs phase and the doc gate).
2. **State root:** default `.workflow` (gitignored scratch). Put it under the docs tree
   (e.g. `docs/workflow`) only if the developer wants each task record committed with its
   PR. The pr phase then commits it.

```
Proposed configuration:

  docs_manifest:  docs/docs.yaml            layout standard · 6 modules · ERD sync on
  state_root:     .workflow                 [gitignored]

Accept? [Y]es / [e]dit / [s]kip docs (no docs phase, no doc gate): ___
```

---

## Step 5 — Project conventions (AI auto-fill, user confirms)

Same pattern as Step 4: AI derives everything from `survey`, presents one
confirmation card.

**Derivation rules:**

```
module_glob       = survey.module_glob              # e.g. "streaming-api/src/modules/*" — v4: seeds docs.yaml modules[].code only; not written to workflow.yaml
schema_paths:
  prisma          = survey.schema_paths.prisma      # e.g. "streaming-api/prisma/schema.prisma"
  graphql         = survey.schema_paths.graphql     # e.g. "streaming-api/src/**/*.graphql"
test_layers       = derived from survey.language(s) + framework markers:
                      - has @nestjs/* in deps      → include "nestjs"
                      - has @apollo/* or *.graphql → include "graphql"
                      - has bullmq in deps         → include "bullmq"
                      - has next in deps           → include "nextjs"
                      - jest/vitest config         → include "unit"
                      - any docker-compose.test.*  → include "integration"
                    fallback: ["unit"]
```

**Confirmation card:**

```
Project conventions (detected from survey):

  module_glob:       <pattern>
  schema_paths:
    prisma:          <path or "—">
    graphql:         <pattern or "—">
  test_layers:       <list>

Accept all? [Y]es / [e]dit specific fields: ___
```

**Concrete example for streaming-workspace:**

```
Project conventions:

  module_glob:       streaming-api/src/modules/*
  schema_paths:
    prisma:          streaming-api/prisma/schema.prisma
    graphql:         streaming-api/src/**/*.graphql
  test_layers:       [unit, integration, graphql, bullmq, nestjs, nextjs]

Accept all? [Y]es / [e]dit specific fields: ___
```

---

## Step 5a — Code intelligence (CodeGraph)

Probe, then confirm — this is one question, not an interview:

```bash
command -v codegraph >/dev/null 2>&1 && echo binary
test -d .codegraph && echo indexed
```

```
Code intelligence:

  CodeGraph: <found + indexed | found, no index yet | not installed>

  With an index, w-task Phases 0b / 2 / 4 ask the graph which files matter instead
  of grepping the tree — same answers, far fewer reads. Without it every phase
  falls back to git grep on its own; nothing breaks either way.

  codegraph.enabled:    auto      (use it whenever an index exists)
  codegraph.auto_index: true      (offer to build one, once, on the first task)

Accept? [Y]es / [e]dit / [d]isable entirely: ___
```

`d` writes `enabled: false` — every phase then uses git grep and never mentions it again.

If the binary is present but `.codegraph/` is missing, do **not** index here — w-task
asks at the start of the first task, when the developer is already waiting on it.
Add `.codegraph/` to `.gitignore` if absent: the index is a local build artefact.

---

## Step 5b — Acceptance verification

```
Acceptance verification (w-task Phase 5b — runs after docs, before the PR):

  Traces every requirement in the ticket to evidence in the code, tests and docs,
  and for UI work compares the implementation against the Figma export so a redrawn
  icon or an eyeballed colour cannot reach the PR. Findings are fixed, committed and
  re-documented in a bounded loop; whatever survives is written up for you in plain
  language instead of being retried forever.

  verify.acceptance:            true    (requirement traceability)
  verify.visual:                auto    (runs when the task has UI + a design ref)
  verify.max_loops:             3       (fix iterations before handing back to you)
  verify.browser_wait_seconds:  180     (how long to wait out a busy browser MCP
                                         before asking you whether to wait or skip)

Accept? [Y]es / [e]dit: ___
```

---

## Step 6 — Commands

Show survey findings. Prefer CI-extracted commands over detected — mark clearly:

```
Project survey:
  Language(s):  <languages>
  Monorepo:     <yes — workspaces: ... | no>
  Source dirs:  <list>

Suggested commands  ([CI] = extracted from CI pipeline, most reliable):
  test:       <command>   [CI] / [detected] / [none detected]
  typecheck:  <command>   [CI] / [detected] / [none detected]
  lint:       <command>   [CI] / [detected] / [none detected]

Press Enter to accept each, or type an override (blank = skip that check):
test       [<value>]: ___
typecheck  [<value>]: ___
lint       [<value>]: ___
```

---

## Step 7 — Repos & PR settings

### 7a — Repos (per-repo default branch)

Use `survey.repos` to present the repo topology. Each repo (the main workspace and
every submodule) carries its **own** default branch — they need not agree.

**Single-repo project** (no submodules) — confirm one value:
```
Default branch for PRs [<survey.repos[0].default_branch or "main">]: ___
```
Record as `repos: [{path: ".", default_branch: <value>, remote: origin}]`.

**Superproject with submodules** — present the detected list, let developer fix any:
```
Detected repos (each has its own default branch — main vs master is fine):

  .            default_branch: main      remote: origin   (main workspace)
  apps/api     default_branch: master    remote: origin   (submodule)
  apps/web     default_branch: main      remote: origin   (submodule)

Accept all? [Y]es / [e]dit a repo's default branch: ___
```
- **e** → ask which path, then the new `default_branch`, re-show.
Record the full `repos:` list.

### 7b — PR options (apply to every repo)

```
Open PRs as drafts? (y/n) [y]: ___
Path to PR body template file (optional, Enter to skip): ___
```

Record `pr.draft`, `pr.template`. `pr.default_branch` is kept in the written file
(= the main workspace `.` default branch) as a fallback for older consumers.

---

## Step 8 — Write config

Write `.claude/workflow.yaml`:

```yaml
# Generated by /w-setup — edit manually if needed. Schema: w-task v4 (wf engine).
# Consumed by: wf (engine + hooks), w-task, w-fix, w-status, w-reset, w-pr, helpers.
version: 4

# Repos this workflow operates on. "." is the main workspace; the rest are git
# submodules, each with its OWN default branch. The pr phase opens one PR per repo.
repos:
  - path: "."
    default_branch: <branch>           # e.g. main
    remote: origin
  # - path: apps/api                   # a git submodule
  #   default_branch: master
  #   remote: origin

issue_tracker:
  type: <github|gitlab|plane|jira|linear|none>
  # tracker-specific fields only when needed:
  url: <url>
  workspace: <workspace>
  project: <project>
  mcp_available: <true|false>      # plane only

workflow:
  state_root: .workflow                    # task state; gitignored unless under docs/
  docs_manifest: <path or null>            # docs.yaml (docs/PROJECT-DOCS.md); null = no docs phase / doc gate

project:
  test_command: <command or null>          # the engine runs these itself in the tdd phase
  typecheck_command: <command or null>
  lint_command: <command or null>
  src_dirs: <list from survey, or []>
  test_layers: <list or [unit]>            # e.g. [unit, request, system]
  dev_server_command: <command or null>    # e.g. bin/dev — null disables the browser phase
  dev_server_port: <port or null>          # e.g. 3000
  codegraph:
    enabled: auto                          # auto | true | false
    auto_index: true

verify:
  acceptance: true                         # requirement-to-evidence traceability
  visual: auto                             # auto | true | false — needs a design reference
  max_loops: 3                             # acceptance fix iterations (counted by wf)
  browser_wait_seconds: 180                # browser lease wait before the w/s choice
  check_timeout_seconds: 900               # per check command in the tdd phase

enforce:                                   # hook enforcement — all default true
  localhost_only: true
  block_force_push: true
  code_edit_lock: true                     # no code before the impact gate
  stop_nudge: true

pr:
  tool: auto                               # auto | gh | glab
  draft: <true|false>
  template: <path or null>
```

**Gitignore handling:** if `state_root` is `.workflow` (or any path outside the docs
tree), add it to `.gitignore`:
```bash
grep -q "^\.workflow" .gitignore 2>/dev/null || echo ".workflow/" >> .gitignore
```
A `state_root` under the docs tree is committed on purpose. The pr phase commits the
task record into the PR.

---

## Step 8b — Hooks (the harness)

The gates are enforced by four hooks, which ship with the `workflow` preset:
`wf-session-start`, `wf-user-prompt-submit`, `wf-pre-tool-use`, `wf-stop`.

1. Check that they are wired: `.claude/settings.json` (or `~/.claude/settings.json`) has
   `UserPromptSubmit`, `PreToolUse`, `SessionStart` and `Stop` entries whose command ends
   in `hooks/wf-<event>.mjs`.
2. Missing:
   - installed from the dotclaude repo → `pnpm install:project workflow --force --symlink`
     (the preset's `settings_patch` wires them);
   - installed as a plugin → run the `setup-dotclaude-preset-hooks` skill and enable all four.
3. Smoke test: `node "$WF" status` prints JSON, and the next session start shows the
   `[w-task] wf CLI:` line.

**Without the UserPromptSubmit hook, no gate can ever open.** `wf` will refuse every
advance. Say this plainly if the developer declines to wire it.

---

## Step 9 — Summary

```
✓ .claude/workflow.yaml written

Survey applied:
  Language:     <language(s)>
  Source dirs:  <list>
  Commands:     from CI / detected / manual

Config written:
  Version:        4
  Repos:          <N> (. → <branch>[, apps/api → master, ...])
  Issue tracker:  <type>
  State root:     .workflow/  (added to .gitignore)
  Docs manifest:  <path — layout, N modules | "none (no docs phase)">
  Hooks:          <wired | MISSING — gates cannot open>
  Enforcement:    localhost-only · no force-push · code lock before impact · stop nudge
  Test:           <command or "none">
  Typecheck:      <command or "none">
  Lint:           <command or "none">
  CodeGraph:      <auto — indexed | auto — not indexed | not installed | disabled>
  Acceptance:     <on — visual auto, max 3 loops | off>
  PR:             <draft/open>, one PR per repo against its own default branch

Next steps:
  /w-task <title or issue URL>      — start a feature task
  /w-fix  <title or issue URL>      — fix a bug or small change
  /w-status                         — check current task state
  /w-document-build-up              — bootstrap docs from existing source code
                                      (run BEFORE /w-task if docs/ is empty)
```
