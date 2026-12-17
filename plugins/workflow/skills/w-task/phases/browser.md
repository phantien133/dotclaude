# Phase: browser  (runs only with UI scope and `project.dev_server_command`)

**Goal:** see the change working at localhost, then let the developer review it.
**Writes:** `browser.json`, `verify.md § Browser Verify`, screenshots · **Gate after:** confirm (or w/s choice when contended)

`browser.json`:
```json
{ "verdict": "verified | not_applicable | unavailable | contended | error", "notes": "<details>", "screenshots": ["browser-<path>.png"] }
```

1. **Not applicable** (plan.md has no UI change) or **unavailable** (no browser MCP
   configured) → write `browser.json` with that verdict and a reason, then `wf done browser`.
2. **Lease the browser**: `wf lock acquire browser --ttl 900` (and `port:<dev_server_port>`).
   If it is held (exit 2), retry every 15s up to `verify.browser_wait_seconds`, reporting
   on one line. Still held → `browser.json` verdict `contended` with the holder, then
   `wf done browser`. The developer chooses wait/skip. Never record contention as skipped.
3. Start the dev server in the background, capture its PID, and poll
   `http://localhost:<port>/` for up to 60s. Timeout → verdict `error`.
4. For each path in `plan.md § UI Changes`: `navigate_page` to `http://localhost:<port><path>`.
   The hook blocks any other host. Assert with one small `evaluate_script` (url, title,
   main selector exists, error banners). Read the console errors, and `take_screenshot`
   to `<task_dir>/browser-<path-slug>.png` (save to a file, never inline).
5. Never submit forms to external endpoints, follow redirects off localhost, or record
   credentials or personal data seen on the page.
6. Kill the dev server. `wf lock release browser` (+ port).
7. Append `## Browser Verify (localhost)` to `verify.md` (path · check · result · notes,
   console error count, screenshots). Write `browser.json`. `wf done browser`.
