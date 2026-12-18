/** Typed view of the API exposed by electron/preload.ts. */
export interface SonoraBridge {
  getVersion(): Promise<string | null>;
  toggleFullscreen(): Promise<boolean>;
  setAlwaysOnTop(value: boolean): Promise<boolean>;
  openExternal(url: string): Promise<boolean>;
}

declare global {
  interface Window {
    sonora?: SonoraBridge;
  }
}

/** The bridge is absent when running in a plain browser (e.g. vite dev without Electron). */
export function getBridge(): SonoraBridge | undefined {
  return typeof window === "undefined" ? undefined : window.sonora;
}
