import { create } from 'zustand';
import type { EngineStatus, Settings } from '@margin/core/types';
import type { SettingsPatch } from '@shared/ipc';

interface AppState {
  settings?: Settings;
  engine?: EngineStatus;
  /** The user chose to browse without an engine for this session. */
  setupDismissed: boolean;
  dismissSetup(): void;
  load(): Promise<void>;
  /** Save settings. `fromSync` marks values pulled from the cloud, which are not uploaded again. */
  update(patch: SettingsPatch, opts?: { fromSync?: boolean }): Promise<void>;
  setEngine(s: EngineStatus): void;
}

function applyTheme(s: Settings) {
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.dataset.board = s.boardTheme;
  document.documentElement.dataset.pieces = s.pieceSet ?? 'cburnett';
}

const changeListeners = new Set<(keys: string[]) => void>();

/** Hear about settings the user changed on this device (cloud sync uploads them). */
export function onSettingsChange(fn: (keys: string[]) => void): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

export const useApp = create<AppState>((set) => ({
  setupDismissed: false,
  dismissSetup() {
    set({ setupDismissed: true });
  },
  async load() {
    const [settings, engine] = await Promise.all([window.margin.settings.get(), window.margin.engine.status()]);
    applyTheme(settings);
    set({ settings, engine });
  },
  async update(patch, opts) {
    const settings = await window.margin.settings.set(patch);
    applyTheme(settings);
    set({ settings });
    if (!opts?.fromSync) for (const fn of changeListeners) fn(Object.keys(patch));
  },
  setEngine(engine) {
    set({ engine });
  },
}));
