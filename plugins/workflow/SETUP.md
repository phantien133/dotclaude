# Setup — workflow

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

### node `[system_binary]`

**Install:**
```sh
Node.js 20+ — runs the bundled wf engine and the hooks.
```

### chrome-devtools `[mcp_server]`

**Setup:** Configuration is injected automatically via `settings_patch`. No additional install needed.

**Docs:** https://github.com/ChromeDevTools/chrome-devtools-mcp

**Notes:** Used by the browser and acceptance phases for localhost verification. The phase is skipped (and noted in the PR) when project.dev_server_command is not set.
