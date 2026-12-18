/** IPC channel names. Mirrored by the preload script; keep in sync. */
export const CHANNELS = {
  appVersion: "sonora:app:version",
  toggleFullscreen: "sonora:window:toggle-fullscreen",
  setAlwaysOnTop: "sonora:window:set-always-on-top",
  openExternal: "sonora:shell:open-external",
} as const;

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(["https:"]);

/** Only plain https links may be opened in the system browser. */
export function isSafeExternalUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return ALLOWED_EXTERNAL_PROTOCOLS.has(url.protocol) && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}
