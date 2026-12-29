import { create } from 'zustand';
import { SYNCED_PREFERENCES, SYNCED_SETTINGS, type SyncedSettingKey } from '@margin/core/sync/records';
import { readLevel } from '@margin/core/level/rating';
import type { SettingsIO } from '@margin/app/sync/engine';
import { getStore } from './store';

export type SyncedValues = Partial<Record<SyncedSettingKey, unknown>>;
/** With what is set for this device alone. */
export type SettingsValues = SyncedValues & { notifyMilestones?: boolean };

/** Same as the desktop's, except phones start on the Fast preset. */
const DEFAULTS: SyncedValues = {
  enginePreset: 'fast',
  theme: 'study',
  boardTheme: 'green',
  pieceSet: 'margin',
  sound: true,
  level: 'auto',
  tryFirst: true,
  stopAt: 'key',
  notes: 'full',
  readAloud: false,
  summaries: true,
};

const KEY = 'settings';
const SYNCED = new Set<string>([...SYNCED_SETTINGS, ...SYNCED_PREFERENCES]);

interface SettingsState {
  values: SettingsValues;
  loaded: boolean;
}

export const useSettings = create<SettingsState>(() => ({ values: DEFAULTS, loaded: false }));

const listeners = new Set<(keys: string[]) => void>();
/** Settings changed on this device (not those that arrived from the cloud). */
export function onSettingsChange(cb: (keys: string[]) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export async function loadSettings(): Promise<void> {
  const saved = await (await getStore()).getMeta<SettingsValues>(KEY);
  const level = readLevel(saved?.level, (saved as { ratingAware?: boolean } | undefined)?.ratingAware);
  useSettings.setState({ values: { ...DEFAULTS, ...saved, level }, loaded: true });
}

async function save(patch: SettingsValues): Promise<void> {
  const values = { ...useSettings.getState().values, ...patch };
  useSettings.setState({ values });
  await (await getStore()).putMeta(KEY, values);
}

export async function updateSettings(patch: SettingsValues): Promise<void> {
  await save(patch);
  const keys = Object.keys(patch);
  listeners.forEach((l) => l(keys));
}

/**
 * Synced settings, including the desktop's tactics and analysis-board
 * preferences, which are kept as they are until those screens exist here.
 */
export const settingsIO: SettingsIO = {
  read: async () => Object.fromEntries(Object.entries(useSettings.getState().values).filter(([k]) => SYNCED.has(k))),
  apply: (values) => save(values),
};
