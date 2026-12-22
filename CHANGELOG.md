# Changelog

## 0.8.0 — DSH Chrome Bridge

First public DSH-adapted fork of Playwright Extension 0.7.0.

### Extension (`extension-src` → `extension/`)

- New brand: **DSH Chrome Bridge**, with AI-generated original artwork (a chubby blue whale/fish hugging a browser window) in 16/32/48/128 px and a 256 px plugin icon.
- Per-machine pairing: `pairing.json` token is preferred by `connect` and `manage` pages; the manual, random extension-local token remains a fallback.
- Auto-connect to local DSH MCP clients with the per-machine token; no Allow click or tab selection when the token matches (same security model as upstream token connections).
- Self-update watch: `chrome.alarms` compares compiled build id against on-disk `build-info.json`; when a Git-synced build differs and no client is connected, the extension reloads itself. A badge (`UPD` / `!`) indicates staged or blocked updates.
- Management page shows bridge build/version, DSH pairing state and connected clients; page title and DSH info updated.
- Added `alarms` permission; kept upstream extension ID, tab ownership, CDP protocol versions 2/3, and MVP3 behaviour.

### DSH integration

- New native Host plugin `@local/dsh-chrome-bridge` (`dsh-plugin/`): lazily mounts a per-Agent official `@deepseek-ai/dsh-mcp-client` at `agent/pre-step`; running agents are attached on hot reload.
- Uses the live DSH session title from `sessionTitle.get(agent.session)` as Playwright MCP `--session-name` / tab-group title, with a distinct session colour.
- Each attached session uses one in-process Node process (official Playwright MCP CLI loaded in-process after argv/env preparation).
- Clean disposal on plugin unload and agent disposal; optional experimental idle release (`-IdleDisposeMinutes`, default 0 = off).
- Global DSH rule management: source `rules/browser-preference.md`; idempotent `tools/apply-dsh-rule.ps1` writes/maintains a marked managed block in `<DSH_HOME>/AGENTS.md` making DSH Chrome Bridge (`mcp__dsh-chrome__browser_*`) the preferred background browser automation path, replacing the legacy browser-priority line while preserving other global rules and backups.
- `tools/install.ps1` applies the rule during installation; `tools/sync.ps1` re-applies it after every Git sync/pull so rule text changes propagate automatically to each machine; `tools/uninstall.ps1` removes the block and restores the legacy line (with `-KeepRule` opt-out).

### Distribution and operations

- `tools/install.ps1`: Windows per-user installer (Node/npm/Git checks, pinned MCP runtime, deterministic extension build, per-machine random pairing token, native DSH bundle, install manifest, optional scheduled sync task).
- `tools/sync.ps1`: bidirectional GitHub/Gitee sync for `main`, auto-commit with rebuild, fast-forward/rebase integration, fast-forward-only pushes, status file/log, lock against overlap.
- `tools/status.ps1`: read-only diagnostics; never prints the token.
- `tools/uninstall.ps1`: removes the sync task and optionally generated bundle/runtime; prints manual DSH/Chrome rollback steps.
- README includes a copy-paste DSH auto-install protocol for new Windows machines.

### Verified on the development machine

- Windows, DSH Desktop 0.3.0-rc.4, Chrome 147.0.7727.56, `@playwright/mcp@0.0.88`.
- Extension unpacked-load, auto-pairing without manual Allow, real Chrome login-state reuse (GitHub signed-in dashboard shown in a new controlled tab), background navigation/new-tab checks on the initial fork, native per-session tab-group naming, hot reload cleanup, and build-change self-update.
