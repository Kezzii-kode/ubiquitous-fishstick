import { contextBridge, ipcRenderer } from "electron";

// Sandboxed preloads can only require "electron", so channel names are inlined.
// Keep in sync with electron/ipc.ts.
const CH = {
  appVersion: "sonora:app:version",
  toggleFullscreen: "sonora:window:toggle-fullscreen",
  setAlwaysOnTop: "sonora:window:set-always-on-top",
  openExternal: "sonora:shell:open-external",
} as const;

const api = {
  getVersion: (): Promise<string | null> => ipcRenderer.invoke(CH.appVersion),
  toggleFullscreen: (): Promise<boolean> => ipcRenderer.invoke(CH.toggleFullscreen),
  setAlwaysOnTop: (value: boolean): Promise<boolean> => ipcRenderer.invoke(CH.setAlwaysOnTop, value),
  openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke(CH.openExternal, url),
};

contextBridge.exposeInMainWorld("sonora", api);
