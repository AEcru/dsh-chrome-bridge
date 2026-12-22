# Third-party notices

## Playwright / Playwright Extension / Playwright MCP

- Upstream project: <https://github.com/microsoft/playwright>
- Upstream Extension package: `packages/extension` (version 0.7.0 at fork time, commit 3e38e4b306c5b944b6efe854ab6c9c9a2f94b52a)
- Playwright MCP runtime: `@playwright/mcp@0.0.88` and its `playwright-core` dependency, installed at runtime without source modification
- Copyright: Microsoft Corporation and Playwright contributors
- License: Apache License 2.0 (full text in `licenses/playwright/LICENSE`)
- Upstream NOTICE: `licenses/playwright/NOTICE`

DSH Chrome Bridge's `extension-src/` is a modified copy of the upstream
Playwright Extension package. Original copyright and Apache-2.0 headers are
retained in modified files. Modifications include:

- per-machine `pairing.json` token resolution (instead of a manually copied token);
- automatic local pairing and generated tab-group self-update/reload behavior;
- settings/branding metadata and the DSH Chrome Bridge icon in `icons/` and `artwork/`.

The upstream project does not endorse this fork. "Playwright" and "DeepSeek" /
DSH names remain the property of their respective owners.

## Runtime dependencies downloaded by the installer

- `@playwright/mcp@0.0.88` (Apache-2.0)
- build-time packages listed in `extension-src/package.json` (React, Vite, TypeScript, etc.) under their respective open-source licenses

No third-party token or credential is included in this repository.
