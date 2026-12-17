# Setup — rails-react

This preset requires external tools not bundled in the plugin.
Complete the steps below after installing the plugin.

## External Dependencies

### mgrep `[claude_plugin]`

**Install:**
```sh
/plugins install mgrep@Mixedbread-Grep
```

**Docs:** https://github.com/mixedbread-ai/mgrep

**Notes:** Semantic code search plugin. settings_patch registers the Mixedbread-Grep marketplace and auto-enables the plugin.

### postgres-mcp `[mcp_server]` ⚠ **[COMPLEX]**

> **Warning:** This dependency requires complex setup (env vars, custom binaries, or
> multi-step installation). It may not be portable to other machines without manual work.

**Install:**
```sh
claude mcp add postgres --env DATABASE_URI=postgresql://<readonly_user>:<pass>@localhost:5432/<db_development> -- uvx postgres-mcp --access-mode=restricted
```

**Docs:** https://github.com/crystaldba/postgres-mcp

**Notes:** Optional — needs DATABASE_URI. Use a read-only role against the development DB; keep --access-mode=restricted.

### node `[system_binary]`

**Install:**
```sh
Node.js 20+ — runs the bundled wf engine and the hooks.
```

### chrome-devtools `[mcp_server]`

**Install:**
```sh
Auto-installs via npx. Requires Node.js and Google Chrome 144+.
```

**Docs:** https://github.com/ChromeDevTools/chrome-devtools-mcp

**Notes:** Drives figma-verify-parity. Without it the parity gate reports NOT RUN, which is deliberately distinct from PASS — a skipped check must stay visible.

### figma `[mcp_server]` *(moderate setup)*

**Install:**
```sh
claude mcp add --transport http figma https://mcp.figma.com/mcp — then run /mcp and authorise in the browser. For the local server instead, enable the MCP server in Figma desktop (Preferences) and point the url at http://127.0.0.1:3845/mcp.
```

**Docs:** https://developers.figma.com/docs/figma-mcp-server/

**Notes:** This is NOT the legacy @figma/mcp REST server. The official server provides get_design_context, get_metadata, get_variable_defs, get_screenshot, get_code_connect_map and a localhost asset endpoint — the rendered reference and real asset exports the legacy REST server never had. A project that keeps the old f-* suite installed must not register both under the name `figma`.
