import { createClient } from '@supabase/supabase-js';
import { useStore } from 'zustand';
import { SYNCED_PREFERENCES, SYNCED_SETTINGS, isSyncedSetting, type SyncedSettingKey } from '@margin/core/sync/records';
import { createSync, type SyncController, type SyncState } from '@margin/app/sync/controller';
import type { SettingsIO } from '@margin/app/sync/engine';
import type { RecapRequest } from '@margin/core/recap/recap';
import type { SettingsPatch } from '@shared/ipc';
import { db } from '../db/schema';
import { onSettingsChange, useApp } from '../lib/appState';
import { useView } from '../features/analysis/store';
import { useTrainerConfig } from '../features/tactics/store';
import { dexieSyncStore } from './store';
import { installTracking } from './tracking';

export type { SyncStatus } from '@margin/app/sync/controller';

const URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
/** Sync exists only in builds configured with a Supabase project. */
export const syncAvailable = !!(URL && KEY);

// ---------- Settings and preferences ----------

const PREF_STORES = {
  'tactics.config': useTrainerConfig,
  'analysis.view': useView,
} as const;

/** Data fields of a zustand store (its functions are not preferences). */
function dataOf(state: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(state).filter(([, v]) => typeof v !== 'function'));
}

const settingsIO: SettingsIO = {
  async read() {
    const s = (await window.margin.settings.get()) as unknown as Record<string, unknown>;
    const out: Partial<Record<SyncedSettingKey, unknown>> = {};
    for (const k of SYNCED_SETTINGS) if (s[k] !== undefined) out[k] = s[k];
    for (const k of SYNCED_PREFERENCES) out[k] = dataOf(PREF_STORES[k].getState());
    return out;
  },
  async apply(values) {
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(values)) {
      if (k === 'tactics.config') useTrainerConfig.setState(v as never);
      else if (k === 'analysis.view') useView.setState(v as never);
      else if (isSyncedSetting(k)) patch[k] = v;
    }
    if (Object.keys(patch).length) await useApp.getState().update(patch as SettingsPatch, { fromSync: true });
  },
};

let sync: SyncController | null = null;
function controller(): SyncController {
  sync ??= createSync({
    client: createClient(URL!, KEY!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: 'margin.auth',
        // The session is kept by the main process, encrypted with the OS keychain.
        storage: {
          getItem: (k) => window.margin.auth.storage.get(k),
          setItem: (k, v) => window.margin.auth.storage.set(k, v),
          removeItem: (k) => window.margin.auth.storage.remove(k),
        },
      },
    }),
    store: dexieSyncStore(db),
    settings: settingsIO,
    isOnline: () => navigator.onLine,
    // Pulled settings are applied as they arrive; the rating is re-read by the tactics screen on its next puzzle.
    onPulled: () => window.dispatchEvent(new CustomEvent('margin:synced')),
  });
  return sync;
}

const signedOut: SyncState = { status: 'signed-out' };
const fallback = { getState: () => signedOut, getInitialState: () => signedOut, subscribe: () => () => {} } as unknown as SyncController['state'];
export function useSync<T = SyncState>(select: (s: SyncState) => T = (s) => s as T): T {
  // Without a Supabase project there is no controller; the account section is hidden then.
  return useStore(syncAvailable ? controller().state : fallback, select);
}

/** Called once at startup. */
export async function initSync(): Promise<void> {
  if (!syncAvailable) return;
  const c = controller();
  installTracking(db, c.changed);
  onSettingsChange((keys) => c.settingsChanged(keys));
  for (const [key, store] of Object.entries(PREF_STORES)) store.subscribe(() => c.settingsChanged([key]));
  window.addEventListener('online', () => void c.syncNow());
  // Pick up what another device did, and leave this one's changes for it.
  window.addEventListener('focus', () => void c.syncNow());
  window.addEventListener('blur', () => void c.flush());
  await c.init();
}

/** Something synced changed that the database hooks don't see. */
export const syncSoon = () => (syncAvailable ? controller().changed() : undefined);
export const syncNow = () => controller().syncNow();
export const sendCode = (email: string) => controller().sendCode(email);
export const verifyCode = (email: string, code: string) => controller().verifyCode(email, code);
export const signOut = () => controller().signOut();
export const summarise = (game: RecapRequest) => controller().summarise(game);
export const deleteAccount = () => controller().deleteAccount();

