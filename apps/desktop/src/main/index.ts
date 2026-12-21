import { app, BrowserWindow, nativeTheme, session, shell } from 'electron';
import { join } from 'node:path';
import { EngineService } from './engine/service';
import { LiveEngines } from './engine/live';
import { registerIpc } from './ipc';
import { SettingsStore } from './settings/store';
import { setUserAgent } from '@margin/core/net/http';

app.setName('Margin');
// Tests run against an isolated profile.
if (process.env.MARGIN_USER_DATA) app.setPath('userData', process.env.MARGIN_USER_DATA);
// One copy of the app: opening it again focuses the window that is already open. Tests launch isolated copies.
if (!process.env.MARGIN_USER_DATA && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

let engine: EngineService | null = null;
let live: LiveEngines | null = null;

function createWindow(settings: SettingsStore): BrowserWindow {
  const dark = settings.get().theme === 'study';
  nativeTheme.themeSource = dark ? 'dark' : 'light';
  const win = new BrowserWindow({
    title: 'Margin',
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: dark ? '#15161A' : '#F4F1EA',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());

  // No navigation away from the app and no new windows; https links open in the browser.
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('destroyed', () => {
    engine?.cancelAllFor(win.webContents);
    void live?.stopLive();
  });

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(__dirname, '../renderer/index.html'));
  return win;
}

void app.whenReady().then(async () => {
  setUserAgent(`Margin/${app.getVersion()} (personal chess analyser; Electron)`);
  // Deny every permission request (camera, notifications, …); the app needs none.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

  const settings = new SettingsStore();
  engine = new EngineService(settings);
  const svc = engine;
  live = new LiveEngines(
    () => (svc.getStatus().state === 'ready' ? svc.getStatus().path : undefined),
    () => settings.get().engineHashMb,
  );
  registerIpc(engine, live, settings);
  await engine.detect();
  createWindow(settings);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(settings);
  });
});

app.on('window-all-closed', () => {
  engine?.shutdown();
  live?.shutdown();
  app.quit();
});

app.on('before-quit', () => {
  engine?.shutdown();
  live?.shutdown();
});
