/**
 * Persistent settings for the DSH Chrome Bridge extension.
 *
 * Missing values keep the original behavior, so upgrading an existing
 * installation does not change how updates are applied until the user
 * explicitly turns an option off in the popup.
 */

export const AUTO_RELOAD_SETTING_KEY = 'dsh-chrome-bridge-auto-reload';

export type BridgeSettings = {
  autoReloadOnUpdate: boolean;
};

export async function getBridgeSettings(): Promise<BridgeSettings> {
  const stored = await chrome.storage.local.get(AUTO_RELOAD_SETTING_KEY).catch(() => ({} as Record<string, unknown>));
  return { autoReloadOnUpdate: stored[AUTO_RELOAD_SETTING_KEY] !== false };
}

export async function setAutoReloadOnUpdate(enabled: boolean): Promise<BridgeSettings> {
  await chrome.storage.local.set({ [AUTO_RELOAD_SETTING_KEY]: enabled });
  return { autoReloadOnUpdate: enabled };
}
