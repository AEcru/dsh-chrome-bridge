# Changelog

## Unreleased

- Automatic tab-group cleanup: idle release is enabled by default (1 minute, configurable with `-IdleDisposeMinutes`, 0 disables). When a DSH session ends, becomes idle, or the extension service worker restarts, the bridge now removes the session's Chrome tab group instead of leaving grey orphan groups: tabs are ungrouped first (so Chrome does not keep a saved group), bridge-created tabs are then closed, and user-adopted tabs stay open as normal tabs. Manual “断开连接” also removes the group while keeping all tabs open.
- Scheduled sync cadence changed from every 5 minutes to twice daily at 08:00 and 20:00 local time; manual `tools/sync.ps1` runs remain available at any time. `tools/sync-task.ps1` is now the shared schedule definition and task helper for `install.ps1`, `sync.ps1` and `status.ps1`; an already-registered enabled task is reconciled automatically on the next sync run after a machine pulls this version, so existing machines adopt the new cadence without reinstalling. Missing or disabled tasks are left alone.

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
- **Hardlink isolation (DSH-only rule scope):** `tools/apply-dsh-rule.ps1` never writes through a hard link. It writes a temporary file and replaces only DSH's `AGENTS.md` directory entry, so if a machine hard-links `~/.dsh/AGENTS.md` to `~/.codex/AGENTS.md` (or another agent's global rules), Codex keeps its original bytes and the DSH rule is installed only for DSH. `-Check` reports a non-mutating NOTE when the target has multiple hard links. README and the integration prompt explicitly tell target agents never to place the DSH rule in Codex/other-agent rule files and to ask the user before repairing an already-affected rule file.
- Rule version `2026-12-22.3` adds explicit `ask_user_question` guidance for missing tools/connections, extension replacement, settings changes, sync conflicts and other user decisions.

### Distribution and operations

- `tools/install.ps1`: Windows per-user installer (Node/npm/Git checks, pinned MCP runtime, deterministic extension build, per-machine random pairing token, native DSH bundle, install manifest, optional scheduled sync task).
- `tools/sync.ps1`: bidirectional GitHub/Gitee sync for `main`, auto-commit with rebuild, fast-forward/rebase integration, fast-forward-only pushes, status file/log, lock against overlap.
- `tools/status.ps1`: read-only diagnostics; never prints the token.
- `tools/uninstall.ps1`: removes the sync task and optionally generated bundle/runtime; prints manual DSH/Chrome rollback steps.
- Portability/safety hardening: optional `-ChromeProfileDirectory` (forwarded as `--profile-dir-name`), installer failure manifest `state/install-error.json`, `status.ps1` reports global-rule state and configured Chrome profile, and README documents when the target DSH agent must ask the user via `ask_user_question` before proceeding.
- Sync safety: `tools/sync.ps1` captures Git stderr without PowerShell 5.1 terminating on ordinary progress output, waits for a 45-second local-edit quiet period on scheduled runs (manual `-CommitNow` overrides), and `npm run sync` commits immediately. Installer and rule PowerShell files containing Chinese text keep a UTF-8 BOM so Windows PowerShell 5.1 parses them correctly.
- Operational docs and the cross-machine integration prompt are version-agnostic: they point to the cloned repository's current manifests, installer output and `status.ps1` rather than hardcoding release/DSH/Chrome versions. The managed rule block no longer embeds a rule revision, and the native plugin template no longer pins a DSH version range; dated numbers remain only in historical verification/changelog records.
- README includes a copy-paste DSH auto-install protocol for new Windows machines.

### Verified on the development machine

- Windows, DSH Desktop 0.3.0-rc.4, Chrome 147.0.7727.56, `@playwright/mcp@0.0.88`.
- Extension unpacked-load, auto-pairing without manual Allow, real Chrome login-state reuse (GitHub signed-in dashboard shown in a new controlled tab), background navigation/new-tab checks on the initial fork, native per-session tab-group naming, hot reload cleanup, and build-change self-update.
