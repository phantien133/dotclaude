# Plugin Index

All presets in this repo and their compiled plugin bundles under `plugins/`. Add new presets via `/preset-wizard` — the wizard updates this file automatically.

→ **[README.md](../README.md)** — install instructions  
→ **[PRESETS.md](PRESETS.md)** — preset schema and authoring guide  
→ **[DEVELOPMENT.md](DEVELOPMENT.md)** — how to author and publish presets

---

## Core

Cross-stack baselines. Stack-agnostic; designed to be inherited.

| Plugin | Preset docs | Description |
|--------|-------------|-------------|
| [`core`](../plugins/core/) | [presets/core/core/README.md](../presets/core/core/README.md) | Universal baseline — context management, productivity, semantic search. |
| [`ai-native`](../plugins/ai-native/) | [presets/core/ai-native/README.md](../presets/core/ai-native/README.md) | Extends `core` — AI self-learning and skill creation. |
| [`developer`](../plugins/developer/) | [presets/core/developer/README.md](../presets/core/developer/README.md) | Extends `ai-native` — GitHub ops, quality gates, architecture planning. |

---

## Framework

Stack or language-specific presets. Inherit from the `developer` chain.

| Plugin | Preset docs | Description |
|--------|-------------|-------------|
| [`typescript`](../plugins/typescript/) | [presets/framework/typescript/README.md](../presets/framework/typescript/README.md) | TypeScript language preset — coding style, idiomatic patterns, testing, security rules, TS code reviewer. Base for any TS framework. |
| [`nestjs`](../plugins/nestjs/) | [presets/framework/nestjs/README.md](../presets/framework/nestjs/README.md) | NestJS modular TypeScript backend — DTO validation, guards, database integration, API design. |
| [`nextjs`](../plugins/nextjs/) | [presets/framework/nextjs/README.md](../presets/framework/nextjs/README.md) | Next.js React app — Turbopack dev server, frontend patterns for production apps. |
| [`react`](../plugins/react/) | [presets/framework/react/README.md](../presets/framework/react/README.md) | React SPA (Vite) — patterns, accessibility, UI design, Playwright E2E. |
| [`rails`](../plugins/rails/) | [presets/framework/rails/README.md](../presets/framework/rails/README.md) | Ruby on Rails (API or full-stack) — 37signals conventions, RSpec, migrations, security, jobs, webhooks. |

---

## Purpose

Workflow or role-specific presets.

| Plugin | Preset docs | Description |
|--------|-------------|-------------|
| [`workflow`](../plugins/workflow/) | [presets/purpose/workflow/README.md](../presets/purpose/workflow/README.md) | w-task v4 harness — state machine with human confirm gates, `wf` engine, enforcement hooks, doc gate. |
| [`nestjs-nextjs`](../plugins/nestjs-nextjs/) | [presets/purpose/nestjs-nextjs/README.md](../presets/purpose/nestjs-nextjs/README.md) | NestJS + Next.js on the workflow harness + Figma (legacy f-* fallback). |
| [`rails-react`](../plugins/rails-react/) | [presets/purpose/rails-react/README.md](../presets/purpose/rails-react/README.md) | Rails API + React SPA on the workflow harness + Figma. |
| [`dotclaude-bootstrap`](../plugins/dotclaude-bootstrap/) | [presets/purpose/dotclaude-bootstrap/README.md](../presets/purpose/dotclaude-bootstrap/README.md) | First-time dotclaude setup — setup wizard, preset-creation wizard, debugger, plugin discovery. |
| [`dotclaude-self`](../plugins/dotclaude-self/) | [presets/purpose/dotclaude-self/README.md](../presets/purpose/dotclaude-self/README.md) | Full dotclaude working environment — preset authoring, self-learning, component picker, skill creator. |
