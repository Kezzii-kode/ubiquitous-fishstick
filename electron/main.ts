import { app, BrowserWindow, ipcMain, shell, type IpcMainInvokeEvent } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import { CHANNELS, isSafeExternalUrl } from "./ipc";

interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized: boolean;
}

const DEFAULT_STATE: WindowState = { width: 1280, height: 800, maximized: false };
const statePath = () => path.join(app.getPath("userData"), "window-state.json");

function loadWindowState(): WindowState {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(), "utf8")) as Partial<WindowState>;
    const width = Number(raw.width);
    const height = Number(raw.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 640 || height < 480) {
      return DEFAULT_STATE;
    }
    return {
      width,
      height,
      x: Number.isFinite(raw.x) ? raw.x : undefined,
      y: Number.isFinite(raw.y) ? raw.y : undefined,
      maximized: raw.maximized === true,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function saveWindowState(win: BrowserWindow): void {
  try {
    const b = win.getNormalBounds();
    const state: WindowState = { ...b, maximized: win.isMaximized() };
    fs.writeFileSync(statePath(), JSON.stringify(state));
  } catch {
    // Persistence is best-effort; never crash on shutdown.
  }
}

let mainWindow: BrowserWindow | null = null;

function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  return mainWindow !== null && event.sender === mainWindow.webContents;
}

function createWindow(): void {
  const state = loadWindowState();
  mainWindow = new BrowserWindow({
    ...state,
    minWidth: 800,
    minHeight: 560,
    backgroundColor: "#07080c",
    title: "Sonora",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  if (state.maximized) mainWindow.maximize();
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("close", () => mainWindow && saveWindowState(mainWindow));
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  // Never allow the app window to navigate away or spawn new windows.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && url.startsWith(devUrl)) return;
    event.preventDefault();
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void mainWindow.loadURL(devUrl);
  else void mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
}

function registerIpc(): void {
  ipcMain.handle(CHANNELS.appVersion, (e) => (isTrustedSender(e) ? app.getVersion() : null));

  ipcMain.handle(CHANNELS.toggleFullscreen, (e) => {
    if (!isTrustedSender(e) || !mainWindow) return false;
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
    return mainWindow.isFullScreen();
  });

  ipcMain.handle(CHANNELS.setAlwaysOnTop, (e, value: unknown) => {
    if (!isTrustedSender(e) || !mainWindow || typeof value !== "boolean") return false;
    mainWindow.setAlwaysOnTop(value);
    return mainWindow.isAlwaysOnTop();
  });

  ipcMain.handle(CHANNELS.openExternal, async (e, url: unknown) => {
    if (!isTrustedSender(e) || typeof url !== "string" || !isSafeExternalUrl(url)) return false;
    await shell.openExternal(url);
    return true;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  void app.whenReady().then(() => {
    registerIpc();
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
