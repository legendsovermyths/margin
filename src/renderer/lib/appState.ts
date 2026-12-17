import { create } from 'zustand';
import type { EngineStatus, Settings } from '@shared/types';
import type { SettingsPatch } from '@shared/ipc';

interface AppState {
  settings?: Settings;
  engine?: EngineStatus;
  /** The user chose to browse without an engine for this session. */
  setupDismissed: boolean;
  dismissSetup(): void;
  load(): Promise<void>;
  update(patch: SettingsPatch): Promise<void>;
  setEngine(s: EngineStatus): void;
}

function applyTheme(s: Settings) {
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.dataset.board = s.boardTheme;
  document.documentElement.dataset.pieces = s.pieceSet ?? 'cburnett';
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
  async update(patch) {
    const settings = await window.margin.settings.set(patch);
    applyTheme(settings);
    set({ settings });
  },
  setEngine(engine) {
    set({ engine });
  },
}));
