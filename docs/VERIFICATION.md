# Verification record — 2026-12-22

> **Historical snapshot only.** Version numbers, commit hashes and rule revisions below describe what was tested on that date. They are not installation requirements and should not be copied into prompts or operational rules; follow the cloned repository's current README, manifests and scripts.

Environment on the development machine:

- Windows 11, Node.js 24.16.0, npm 11.13.0, Git 2.54.0
- DSH Desktop 0.3.0-rc.4 (`DSH_PROFILE=desktop`)
- Google Chrome 147.0.7727.56; Edge 159.0.4402.72 also present
- Playwright Extension upstream 0.7.0 → DSH Chrome Bridge fork 0.8.0
- Official `@playwright/mcp@0.0.88` pinned under `<install-root>\runtime`

## Build and load

- `npm ci --prefix extension-src --ignore-scripts` installed 46 build packages; `npm run typecheck` passed for both `tsconfig.json` and `tsconfig.ui.json`.
- Vite 8.1.7 built the client and service worker environments; output copied to `extension/` with embedded build id.
- Rebuilding from a clean committed tree produced zero Git diff (deterministic build; `build-info.json` unchanged).
- In `chrome://extensions` with Developer mode on, the store Playwright Extension 0.7.0 was removed and `DSH Chrome Bridge 0.8.0` loaded via **Load unpacked** from `<install-root>\repo\extension`. The loaded extension reports ID `mmlmfjhmonkocbjadbfplnigmagldckm`, same as upstream so unmodified Playwright MCP can connect. The new icon and title appear on `manage.html`.
- The original extension's per-machine token was not copied; DSH Chrome Bridge generated its own random `extension/pairing.json` (git-ignored) during install.

## Auto-pairing and login-state reuse

- `tools/mcp-entry.mjs` read the pairing token and passed it to Playwright MCP as `PLAYWRIGHT_MCP_EXTENSION_TOKEN`. No user click on “Allow” and no tab selection were performed for the successful fork connection.
- `browser_tabs {action:"list"}` returned one owned `about:blank` tab. `manage.html` showed connected client `dsh-mcp-client`, one tab, and the DSH pairing card without printing the token.
- `browser_navigate` to `https://github.com/` returned title “GitHub”; the generated accessibility snapshot contained `Dashboard` and `Dashboard menu`, proving the existing Chrome profile's login state was used. No account name or private data was extracted during that check.

## Background behaviour

- With the earlier official extension, after user switched to their own tab, `browser_navigate` to `https://example.com/` and `browser_tabs new` for `https://example.org/` completed in a tab belonging to the agent's tab group; the user's active tab ID did not change, the window title stayed on the user's tab, and CUA reported `focused=false` before and after. Both agent tabs were `selected=false`.
- The fork extension then performed automatic token connections without manual approval.
- **Chrome 147 limitation:** when a session connects for the first time, Playwright MCP launches Chrome with the connect-page URL. Chrome 147 ignores `--open-in-background`, so the connect tab can appear active briefly; it converts to the session's `about:blank` controlled tab automatically. Upstream documents fully background connect-page opening only for Chrome 158.0.8127.2+ with a token.

## Native DSH adapter

- Final plugin `@local/dsh-chrome-bridge` resolved the running DSH installation's `@deepseek-ai/dsh-mcp-client` via `process.resourcesPath/app.asar/...` and mounted Agent-scoped clients.
- On plugin enable with 9 live DSH agents, only the 2 currently `running` agents were attached. Each attached agent receives a session-colored tab group whose title is the live `sessionTitle.get(agent.session).title` — e.g. the current session's title `调研dsh浏览器后台自动化插件`.
- DSH's MCP tool names are stable under `mcp__dsh-chrome__browser_*`; calls from the current agent reached its own client. No manual approval or extension token copy was involved.
- Chrome's UIA text for newly created groups can transiently report `未命名群组`; a window screenshot confirmed the visible tab-group label and color match the DSH session title/color.
- Optimization comparison (measured in this session, approximate working set from Task Manager/WorkingSet64):
  - First eager prototype: 9 agents × (wrapper + Playwright MCP child) plus a previous generic client → 20 Node processes, about 1,425 MB total.
  - Optimized final: lazy attach + in-process CLI → 2 Node processes for 2 running agents, about 210–218 MB total. No processes are started for the 7 idle live agents. Each attached session is one Node process.
- Cleanup: disabling the bundle disposed the 2 clients and reduced our Node process count to 0. The stale trial namespace `dsh-native` from an earlier prototype is expected to disappear on the next DSH restart; final namespace is `dsh-chrome`.

## Self-update

- Disk build `0.8.0+9084d8018e01` (new icons) replaced loaded build `0.8.0+cd977ab021a0`; while no client was connected, the extension's alarm fetched `build-info.json`, detected the mismatch, and reloaded itself. Reopened management page displayed the new build.
- After source UI changes, disk build `0.8.0+12bbaeea7e3b` was loaded by disabling/re-enabling the DSH bundle (disconnect releases clients); reopened management page showed `0.8.0+12bbaeea7e3b` and the updated “DSH Chrome Bridge” heading. The `buildId` covers source, manifest, package and icons.
- Not yet verified in real time: update reload while a DSH client connection is active and idle — by design reload is deferred until no client is connected; verify behavior after Git sync with active/idle sessions before relying on that mode.

## Global DSH rule maintenance

- Source template `rules/browser-preference.md` contains a marked `浏览器操作优先级（DSH Chrome Bridge）` block requiring browser/web automation to prefer `mcp__dsh-chrome__browser_*`, not to default to `cua_run_code` on the Chrome window, and to fall back only when the bridge tools are unavailable/fail.
- `tools/apply-dsh-rule.ps1` applied the rule to this machine's `C:\Users\admin\.dsh\AGENTS.md`: the legacy browser rule at line 7 was replaced and the managed block was appended at the end (inside the file's BEGIN/END markers). The preceding 15,321-byte file was backed up to `<install-root>\state\rule-backups\AGENTS-20261222-120052-306.md`; running the script again reported `unchanged` (idempotent).
- DSH reloaded the updated global rules on the next model step (new instructions appeared in the following system reminder), confirming the global rule takes effect without a manual copy. This happened again after the remote rule refinement below (version `2026-12-22.2` loaded automatically).
- Tested on a temporary copy of `AGENTS.md`: first apply installs the block, second apply reports `unchanged`, `-Remove` removes the block and restores the original legacy line; only trailing blank lines differed after the round trip.
- `tools/install.ps1` calls the rule application automatically. `tools/sync.ps1` calls it after integrating remote changes and recording the result in `sync-status.json.globalRule`.
- **Remote → global rule propagation verified:** a second fresh clone modified `rules/browser-preference.md` (added rule version `2026-12-22.2` and a clarification to call the already-registered tools without reading `pairing.json`), committed `9018d10`, and pushed only to GitHub. Local `tools/sync.ps1` then fast-forwarded from `github/main`, rebuilt the extension deterministically (no diff), re-applied the changed rule block to `C:\Users\admin\.dsh\AGENTS.md` (new backup `AGENTS-20261222-120256-522.md`), and pushed Gitee. Both remotes and local matched `9018d10857d1`; DSH loaded the new rule text in the next system reminder.
- **Installer → global rule end-to-end verified:** an isolated clone of the repository was installed with `-NoSyncTask` into a temporary root and a temporary `DSH_HOME` seeded with the original `AGENTS.md`. The cloned `apply-dsh-rule.ps1` retained its UTF-8 BOM (bytes `EF BB BF`); the installer produced the runtime, extension build, native bundle, state manifest and `${DSH_HOME}/AGENTS.md` with the legacy line replaced and version `2026-12-22.2` managed block present. The temporary root, runtime and DSH home were then removed.
- Rule version `2026-12-22.3` added explicit `ask_user_question` guidance for blockers/user decisions; version `2026-12-22.4` added the first-install exception allowing `cua_run_code` only for loading the extension in `chrome://extensions` before the bridge exists. The current global rule reports `current` in `status.ps1` and DSH has loaded `.4`.
- **Scheduled-rule refresh verified, with a safety fix:** while the template was being edited locally, the 5-minute scheduled sync applied `.3` to global `AGENTS.md` (DSH loaded it) but also auto-committed a partially edited README. `tools/sync.ps1` now refuses to auto-commit when a changed file was modified within the last 45 seconds; verified that a run without `-CommitNow` exited 0 with `ok=true`, `skipped=recent-local-edits` and made no commit; `-CommitNow` then committed and pushed both remotes. The scheduled task keeps the quiet-period guard.
- **Failure diagnostics verified:** installer parameter validation for an invalid `-ChromeProfileDirectory` exited 1 and wrote `state/install-error.json` with `message` and an actionable `hint` referencing the README “异常处理与向用户确认” section. The Chinese hint initially exposed a PowerShell 5.1 BOM issue; `tools/install.ps1` was given a UTF-8 BOM and the test then produced correct UTF-8 JSON. Cloned `install.ps1` and `apply-dsh-rule.ps1` retain their BOMs.
- **Not verified on a real second Chrome profile:** `mcp-entry.mjs` now reads `state/install.json.chromeProfileDirectory` and forwards non-`Default` names as `--profile-dir-name`; only the default-profile path was exercised on a real Chrome, while the non-default parameter path was statically checked. When in doubt the target DSH agent must ask the user for the exact `chrome://version` profile directory per README.
- **Final clean-clone acceptance (commit `c6dd54f`):** cloned the public GitHub repository into an isolated temporary root and a seeded temporary `DSH_HOME`, then ran `tools/install.ps1 -NoSyncTask -SkipBuild -ChromeProfileDirectory "Profile 1" -Quiet`. Exit code 0; `state/install.json` recorded `version=0.8.0`, `buildId=0.8.0+12bbaeea7e3b`, `chromeProfileDirectory=Profile 1` and the rule script path; the runtime and native bundle existed; `${DSH_HOME}/AGENTS.md` contained the replaced legacy line and rule version `2026-12-22.4`; `git status --porcelain` in the clone stayed empty (pairing file git-ignored). Temporary clone/home/runtime were removed afterward.
- **Hardlink isolation regression (DSH-only scope):** On a real Windows machine, `~/.dsh/AGENTS.md` and `~/.codex/AGENTS.md` were found to be NTFS hard links to the same file (identical `fsutil file queryfileid`; `fsutil hardlink list` listed both paths). The earlier in-place write therefore also placed the DSH managed block into Codex's global rules. Diagnosis of that machine was read-only; existing contaminated files require a separate, user-confirmed repair and are never silently rewritten by upgrades. The repository script was fixed to write a temporary file and replace only DSH's directory entry, and `-Check` reports a NOTE without writing when multiple links exist. Isolated regression test: created two hard-linked temp files from the original 15,321-byte `AGENTS.md`; after apply, only the DSH file had the managed block, the Codex-side file stayed byte-identical to the original backup (same SHA-256), file IDs differed, each path had one link; second apply was unchanged; `-Remove` cleaned only DSH's file and the other file stayed clean. Temporary test directory was deleted.

## Git distribution

- Initial commit `48ec98f` pushed to GitHub `AEcru/dsh-chrome-bridge` and Gitee `aecru/dsh-chrome-bridge`.
- `tools/sync.ps1` auto-committed local README update (`ccfdf5c`), rebuilt, and pushed/backfilled both remotes. A transient GitHub network error occurred during one push but the commit arrived; rerunning sync completed with both remotes at the same commit.
- `docs/VERIFICATION.md` was first committed from a separate clone (`687d44d`) and pushed only to GitHub. Local `tools/sync.ps1` initially exposed a Windows PowerShell 5.1 bug: normal Git stderr progress was turned into a terminating `NativeCommandError`. `Invoke-Git` was fixed to capture stderr under `ErrorActionPreference=Continue` and judge only by exit code. The next sync auto-committed the fix, rebased it onto GitHub's `687d44d`, verified the rebuilt extension was unchanged, and pushed both remotes (`9a50e54`).
- Final installer run registered the current-user scheduled task `DSH Chrome Bridge Sync` (every 5 minutes; status Ready). `schtasks /Run` executed it once and updated `state/sync-status.json` with `ok: true`. Scheduled-task operation is verified, as is a real two-way link: GitHub-only commit from the second clone → local pull/rebase → Gitee push, with GitHub, Gitee and local at the same commit.
- GitHub repository is public. Gitee repository was created via API as private despite requesting public (API PATCH visibility attempts returned HTTP 400); the owner then set it to public/open-source manually. Verified afterward with unauthenticated requests: `https://gitee.com/aecru/dsh-chrome-bridge/raw/main/README.md` returned HTTP 200, the Gitee API reported `private=false, public=true, default_branch=main`, and unauthenticated `git ls-remote` returned the shared main commit. Both repositories are now anonymous-readable; pushing edits still needs each machine's own Git credentials.

## Cleanup and privacy

- No token value from either Git provider or `extension/pairing.json` is stored in this repository or printed by the scripts.
- Temporary probe files and generated test tabs were removed; the remaining Chrome window contains only the user's tabs. Re-running the final installer + bundle reload completed with the native plugin active, two attached processes for two running agents, and no test tabs left. The locally installed sync scheduled task is enabled.

## Daily sync schedule update

- On 2026-12-22 the local Windows task `DSH Chrome Bridge Sync` was changed from a 5-minute repetition to two daily triggers at 08:00 and 20:00 local time (machine time zone +08:00). `tools/status.ps1` reported `sync schedule : daily at 08:00, 20:00 (local), actual: daily 08:00; daily 20:00 [state=current]`; `Get-ScheduledTaskInfo` reported the next run as `2026-12-23 08:00:00`, with no run at 23:03 after the change.
- Commit `9a644b8` introduced `tools/sync-task.ps1` as the shared schedule helper for `install.ps1` (registers daily triggers), `sync.ps1` (reconciles an existing task), and `status.ps1` (read-only diagnostics). README and CHANGELOG were updated.
- Windows PowerShell 5.1 parsed all `tools/*.ps1` scripts without errors. Isolated temporary-task tests (removed afterward) verified: legacy 5-minute trigger → `updated` to daily 08:00/20:00 with the existing action preserved; second run → `unchanged`; missing task → `not-registered` without creating one; disabled task → left disabled; `Register-DshSyncTask` → daily triggers with the hidden PowerShell action. No temporary tasks remained.
- Commit `9a644b8` was pushed to `origin` (Gitee) and matched `git ls-remote origin refs/heads/main`. A manual `tools/sync.ps1` run exited 0, logged `Sync schedule: daily at 08:00, 20:00 [unchanged]`, and `state/sync-status.json` recorded `ok=true`, `schedule=unchanged`, `commit=9a644b82a6d6cd6b46e62bf72bca0c39d1552214`.
