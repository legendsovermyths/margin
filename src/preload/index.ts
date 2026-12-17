import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC } from '@shared/channels';
import type { MarginApi } from '@shared/ipc';

function subscribe<T>(channel: string, cb: (e: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: MarginApi = {
  engine: {
    status: () => ipcRenderer.invoke(IPC.engineStatus),
    detect: () => ipcRenderer.invoke(IPC.engineDetect),
    setBinary: (path) => ipcRenderer.invoke(IPC.engineSetBinary, path),
    pickBinary: () => ipcRenderer.invoke(IPC.enginePickBinary),
    analyse: (job) => ipcRenderer.invoke(IPC.engineAnalyse, job),
    cancel: (jobId) => ipcRenderer.invoke(IPC.engineCancel, jobId),
    onResult: (cb) => subscribe(IPC.engineResult, cb),
    onProgress: (cb) => subscribe(IPC.engineProgress, cb),
    onJobDone: (cb) => subscribe(IPC.engineJobDone, cb),
  },
  chesscom: {
    archives: (username) => ipcRenderer.invoke(IPC.chesscomArchives, username),
    month: (req) => ipcRenderer.invoke(IPC.chesscomMonth, req),
  },
  tablebase: {
    probe: (fen) => ipcRenderer.invoke(IPC.tablebaseProbe, fen),
  },
  llm: {
    rephrase: (req) => ipcRenderer.invoke(IPC.llmRephrase, req),
    test: () => ipcRenderer.invoke(IPC.llmTest),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    set: (patch) => ipcRenderer.invoke(IPC.settingsSet, patch),
    setApiKey: (key) => ipcRenderer.invoke(IPC.settingsSetApiKey, key),
    importCredentialFile: () => ipcRenderer.invoke(IPC.settingsImportCredential),
  },
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo),
    openExternal: (url) => ipcRenderer.invoke(IPC.appOpenExternal, url),
    saveFile: (req) => ipcRenderer.invoke(IPC.appSaveFile, req),
  },
};

contextBridge.exposeInMainWorld('margin', api);
