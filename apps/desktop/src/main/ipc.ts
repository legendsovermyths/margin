import { clipboard, nativeImage, app, dialog, ipcMain, shell, BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import {
  AnalyseJobSchema,
  ExplorerRequestSchema,
  LiveRequestSchema,
  PlayRequestSchema,
  PuzzleQuerySchema,
  IPC,
  MonthRequestSchema,
  CoachRequestSchema,
  CoachBubblesRequestSchema,
  HumanQueriesSchema,
  PngSchema,
  SaveFileSchema,
  SettingsPatchSchema,
  UsernameSchema,
} from '@shared/ipc';
import { z } from 'zod';
import type { EngineService } from './engine/service';
import type { LiveEngines } from './engine/live';
import { AuthStorage } from './auth';
import { queryExplorer } from '@margin/core/net/explorer';
import { HumanModel } from '@margin/core/human/node';
import { PuzzleBank } from './tactics/bank';
import { join } from 'node:path';
import { fetchArchives, fetchMonth } from '@margin/core/net/chesscom';
import { probeTablebase } from '@margin/core/net/tablebase';
import { readFile } from 'node:fs/promises';
import { coach, coachBubbles } from './llm/coach';
import { testRephrase } from './llm/rephrase';
import { clearTokenCache } from './llm/vertexAuth';
import type { SettingsStore } from './settings/store';

const EXTERNAL_HOSTS = new Set(['www.chess.com', 'chess.com', 'lichess.org', 'www.lichess.org', 'github.com']);

/** Wrap a handler so payloads are schema-validated and errors are readable. */
function handle<S extends z.ZodTypeAny, R>(
  channel: string,
  schema: S,
  fn: (arg: z.infer<S>, e: IpcMainInvokeEvent) => R | Promise<R>,
): void {
  ipcMain.handle(channel, async (e, raw: unknown) => {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new Error(`Invalid request on ${channel}: ${parsed.error.issues[0]?.message ?? 'bad input'}`);
    return fn(parsed.data, e);
  });
}

export function registerIpc(engine: EngineService, live: LiveEngines, settings: SettingsStore): void {
  const none = z.undefined().or(z.null());

  handle(IPC.engineStatus, none, () => engine.getStatus());
  handle(IPC.engineDetect, none, () => engine.detect());
  handle(IPC.engineSetBinary, z.string().min(1).max(1024), (p) => engine.setBinary(p));
  handle(IPC.enginePickBinary, none, async (_a, e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts: Electron.OpenDialogOptions = {
      title: 'Choose a Stockfish binary',
      properties: ['openFile', 'showHiddenFiles'],
      defaultPath: '/opt/homebrew/bin',
    };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !r.filePaths[0]) return null;
    return engine.setBinary(r.filePaths[0]);
  });
  handle(IPC.engineAnalyse, AnalyseJobSchema, (job, e) => {
    engine.enqueue(job, e.sender);
  });
  handle(IPC.engineCancel, z.string().max(64), (id) => engine.cancel(id));
  handle(IPC.engineLiveStart, LiveRequestSchema, (req, e) => {
    void live.start(req, e.sender).catch((err: Error) => console.warn('[live]', err.message));
  });
  handle(IPC.engineLiveStop, none, () => live.stopLive());
  handle(IPC.enginePlay, PlayRequestSchema, (req) => live.play(req));
  const human = new HumanModel(join(app.getAppPath(), 'resources/human/maia3-5m.onnx'));
  handle(IPC.humanMoves, HumanQueriesSchema, (items) => human.moves(items));
  const bank = new PuzzleBank(join(app.getAppPath(), 'resources/puzzles/puzzles.tsv.gz'));
  handle(IPC.tacticsInfo, none, async () => {
    await bank.load();
    return bank.info();
  });
  handle(IPC.tacticsNext, PuzzleQuerySchema, async (q) => {
    await bank.load();
    return bank.next(q);
  });
  handle(IPC.tacticsCount, PuzzleQuerySchema, async (q) => {
    await bank.load();
    return bank.countMatching(q);
  });
  handle(IPC.explorerQuery, ExplorerRequestSchema, (req) => queryExplorer(req, settings.getLichessToken()));
  handle(IPC.settingsSetLichessToken, z.string().max(200).nullable(), (t) => settings.setLichessToken(t));

  handle(IPC.chesscomArchives, UsernameSchema, (u) => fetchArchives(u));
  handle(IPC.chesscomMonth, MonthRequestSchema, (r) => fetchMonth(r.url, r.etag));
  handle(IPC.tablebaseProbe, z.string().min(10).max(120), (fen) => probeTablebase(fen));

  handle(IPC.llmCoach, CoachRequestSchema, (req) => coach(req, settings));
  handle(IPC.llmCoachBubbles, CoachBubblesRequestSchema, (req) => coachBubbles(req, settings));
  handle(IPC.llmTest, none, () => testRephrase(settings));

  handle(IPC.settingsGet, none, () => settings.get());
  handle(IPC.settingsSet, SettingsPatchSchema, (patch) => {
    const next = settings.set(patch);
    return next;
  });
  handle(IPC.settingsSetApiKey, z.string().max(20_000).nullable(), (key) => {
    clearTokenCache();
    return settings.setApiKey(key);
  });
  handle(IPC.settingsImportCredential, none, async (_a, e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts: Electron.OpenDialogOptions = {
      title: 'Choose a Google Cloud service-account key (JSON)',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !r.filePaths[0]) return null;
    const json = await readFile(r.filePaths[0], 'utf8');
    settings.set({ llm: { provider: 'vertex' } });
    clearTokenCache();
    return settings.setApiKey(json);
  });

  handle(IPC.appInfo, none, () => ({
    version: app.getVersion(),
    platform: process.platform,
    cpus: cpus().length,
    userData: app.getPath('userData'),
  }));
  const auth = new AuthStorage();
  const key = z.string().min(1).max(200);
  handle(IPC.authStorageGet, key, (k) => auth.get(k));
  handle(IPC.authStorageSet, z.object({ key, value: z.string().max(100_000) }), ({ key: k, value }) => auth.set(k, value));
  handle(IPC.authStorageRemove, key, (k) => auth.remove(k));
  handle(IPC.appOpenExternal, z.string().url(), async (url) => {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !EXTERNAL_HOSTS.has(u.hostname)) throw new Error('External link not allowed');
    await shell.openExternal(url);
  });
  handle(IPC.appCopyImage, PngSchema, async (png) => clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(png))));
  handle(IPC.appSaveFile, SaveFileSchema, async (req, e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts: Electron.SaveDialogOptions = { defaultPath: req.defaultName, filters: req.filters };
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return { saved: false };
    await writeFile(r.filePath, req.content, 'utf8');
    return { saved: true, path: r.filePath };
  });
}
