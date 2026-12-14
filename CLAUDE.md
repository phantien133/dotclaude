# CLAUDE.md — dotclaude

Personal repo for managing Claude Code config (claudekit core + preset manifests + TS
installer). When opening Claude Code in this folder, the information below is the primary context.

## Owner & Communication

- Owner: phantien133 (phanqtien@gmail.com).
- Communication: **English** for all responses, code, file names, identifiers, and commit messages.
- Keep answers concise and actionable — no need to explain basics.

## Architecture

```
dotclaude/
├── CLAUDE.md / README.md / ABOUT.md / dependencies.yaml
├── package.json + tsconfig.json + vitest.config.ts + pnpm-lock.yaml
│
├── claudekit/                      # Core kit, source-grouped (see § Source layout below)
│   ├── everything-claude-code/     # vendored from affaan-m/everything-claude-code
│   │   └── {agents,skills,commands,hooks,rules}/
│   ├── anthropic-skills/           # vendored from anthropics/skills
│   │   └── skills/
│   ├── openai-skills/              # vendored from openai/skills (Figma's own skills)
│   │   └── skills/                 # figma, figma-implement-design, figma-use, …
│   ├── 37signals-skills/           # vendored from marckohlbrugge/37signals-skills (Rails)
│   │   └── skills/
│   ├── pproenca-skills/            # vendored from pproenca/dot-skills (RSpec rails-testing)
│   │   └── skills/
│   ├── dotclaude/                  # self-authored — phantien133/dotclaude
│   │   ├── dotclaude-self/         # preset wizards, component picker, plugin discovery
│   │   ├── workflow/               # w-* dev workflow (w-task v4 dispatcher + phases/, wf skill, wf-* hooks)
│   │   └── figma/                  # f-* Figma integration suite
│   ├── private/                    # GITIGNORED — per-project overrides
│   └── private.example/            # TRACKED skeleton
│
├── presets/                        # Pure manifest
│   ├── {core,framework,purpose}/<name>/preset.yaml + README.md [+ scripts/ hooks/]
│   ├── private/ + private.example/
│   └── schema/*.schema.json        # Generated from zod
│
├── plugins/                        # Build artifacts for marketplace
├── marketplace.json                # Local marketplace index
├── upstream/                       # Submodules — sync_source + docs
└── scripts/                        # 100% TS via tsx
    ├── install.ts                  # Entry: validate | list | user | project | uninstall | upgrade | audit
    ├── sync-from-upstream.ts
    ├── generate-schemas.ts
    ├── build-plugin.ts + publish-plugin.ts
    ├── init-private.ts + clean-backups.ts
    ├── build-wf.ts                 # bundles scripts/wf → claudekit/dotclaude/workflow/skills/wf/bin/wf.mjs
    ├── wf/                         # w-task v4 engine (state machine, gates, hooks, docs manifest)
    └── lib/{schema,yaml,paths,sidecar,preset,resolver,fs-ops,manifest,settings-merge,lifecycle,marketplace,plugin-build,upstream,logger}.ts
```

See `docs/architecture.md` for design decisions (CQs), resolver flow, and plugin build flow.

---

## Common Workflows

### New machine setup

```bash
git clone --recursive git@github.com:phantien133/dotclaude.git
cd dotclaude
pnpm install
pnpm typecheck && pnpm test
# Then: pnpm init-private + restore private content from cloud sync
```

### Source layout

`claudekit/` is grouped by upstream source. Each component lives under
`claudekit/<source>/<type>/<name>` and presets reference it as
`{name, source}`:

| Source alias | Folder | Origin |
|---|---|---|
| `everything-claude-code` | `claudekit/everything-claude-code/` | affaan-m/everything-claude-code |
| `anthropic-skills` | `claudekit/anthropic-skills/` | anthropics/skills |
| `openai-skills` | `claudekit/openai-skills/` | openai/skills — Figma-authored figma-* skills, **Figma Developer Terms** (not MIT); keep each skill's `LICENSE.txt` |
| `37signals-skills` | `claudekit/37signals-skills/` | marckohlbrugge/37signals-skills — Rails-the-37signals-way skills; MIT, but Fizzy code examples are **O'Saasy License** |
| `pproenca-skills` | `claudekit/pproenca-skills/` | pproenca/dot-skills — RSpec rails-testing (MIT) |
| `dotclaude-self` | `claudekit/dotclaude/dotclaude-self/` | self — preset wizards |
| `workflow` | `claudekit/dotclaude/workflow/` | self — w-* dev workflow |
| `figma` | `claudekit/dotclaude/figma/` | self — f-* Figma suite |
| `private` | `claudekit/private/` | gitignored — per-project |

### Vendor a new component from upstream

Use the `dotclaude-component-picker` skill — it covers the full 8-step pipeline
(browse → evaluate → cross-reference scan → vendor → sidecar → preset → install → verify).

Quick manual path if needed:

```bash
# Copy file/folder into the matching source folder
cp upstream/<alias>/<type>/<name>.md claudekit/<source>/<type>/<name>.md

# Get pin
git -C upstream/<alias> rev-parse HEAD

# Create sidecar, then verify
pnpm typecheck && pnpm test
```

See `docs/PROVENANCE.md` for sidecar schema.

### Create a new preset

```bash
KIND=core; NAME=my-baseline
mkdir -p presets/$KIND/$NAME
cp presets/core/developer/preset.yaml presets/$KIND/$NAME/preset.yaml
cp presets/core/developer/README.md   presets/$KIND/$NAME/README.md
$EDITOR presets/$KIND/$NAME/preset.yaml
pnpm validate $NAME --kind $KIND
```

See `docs/PRESETS.md` for schema + authoring guide.

### Sync upstream

```bash
git submodule update --remote upstream/everything-claude-code
git -C upstream/everything-claude-code rev-parse HEAD  # update dependencies.yaml pinned_commit
pnpm sync agents/code-reviewer                         # diff per-component
# Manually merge, update sidecar.source.commit if adopting
```

### Regenerate JSON Schema

```bash
pnpm schema:generate   # idempotent, commit result to git
```

After editing `scripts/lib/schema.ts`, run this to keep JSON Schema in sync.

### Build and publish a plugin

```bash
pnpm build-plugin personal-baseline --clean
pnpm publish-plugin personal-baseline --clean
# Then copy plugins/<name>/ to the marketplace repo and push
```

Plugin output: `plugins/<preset-name>/` with `.claude-plugin/plugin.json` + component files.
No sidecar files are included in the bundle. `agents` and `hooks` are auto-discovered by
Claude Code — never declared in plugin.json.

---

## Planning

- Planning documents go in `docs/plan/<name>.md`.
- `docs/plan/` is gitignored — plans are local-only, never committed to the repo.
- When starting a multi-step task, create a plan file in `docs/plan/` and keep it updated.

---

## Code Editing Principles

1. **Schema-first**: changing data shape → edit zod schema first, regen JSON Schema,
   then update consumers. Tests must pass.
2. **Sidecar sync**: editing a component in `claudekit/` → set `modified: true` +
   update `modifications:` text. Don't forget.
3. **Strict TS**: `exactOptionalPropertyTypes` + `noUncheckedIndexedAccess` in
   tsconfig — code must handle `undefined` explicitly. No arbitrary casts.
4. **Conventional commits**: `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`. English headers.
5. **Commit small**: 1 commit per change — easier to revert.
6. **Verify before destructive ops**: before `git rm` / `rm -rf` / submodule deinit,
   confirm with owner — do not act unilaterally.

---

## Common Pitfalls

- **`pnpm list` vs `pnpm run list`**: pnpm built-in `list` takes priority. Use
  `pnpm run list` to call the preset list script.
- **`pnpm install` vs `pnpm install:project`**: `pnpm install <name>` is intercepted
  by pnpm as an npm install command. Use `pnpm install:project <preset>` or
  `pnpm install:user <preset>` to invoke the dotclaude installer.
- **Date in YAML**: js-yaml by default parses `2026-05-08` as a Date object. This repo uses
  `lib/yaml.ts` with `CORE_SCHEMA` to keep it as a string. Do not `import yaml from 'js-yaml'`
  directly — use `import { loadYaml, dumpYaml } from './lib/yaml.ts'`.
- **Sidecar path**: file-component sidecar = `<name>.source.yaml` in same dir;
  folder-component = `SOURCE.yaml` INSIDE the folder. Installer must EXCLUDE
  `SOURCE.yaml` when copying a folder to a target.
- **wf bundle is generated**: after editing `scripts/wf/*.ts`, run `pnpm build:wf` and commit
  `claudekit/dotclaude/workflow/skills/wf/bin/wf.mjs` — a test fails when it drifts.
- **Preset component refs are objects, not strings**: every entry under
  `components.<type>` is `{name, source}` — bare strings no longer parse. The
  `source` value must be one of the aliases in § Source layout above.

---

## References

| Doc | Contents |
|---|---|
| `ABOUT.md` | What dotclaude is + kit development setup |
| `docs/architecture.md` | Design decisions (CQs), resolver + plugin flows |
| `docs/PROVENANCE.md` | Sidecar schema + sync workflow |
| `docs/PRESETS.md` | Preset schema + authoring guide |
| `docs/PRIVATE.md` | private/ convention + bootstrap |
| `docs/INSTALL.md` | Installer usage |
| `docs/PROJECT-DOCS.md` | Project documents standard (`docs.yaml`) used by the workflow |
| `dependencies.yaml` | Upstream sources (9 submodules) + pinned commits |
