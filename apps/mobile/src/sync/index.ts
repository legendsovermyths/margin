import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';
import { create, useStore } from 'zustand';
import { createSync, type SyncController, type SyncState } from '@margin/app/sync/controller';
import type { RecapRequest } from '@margin/core/recap/recap';
import { mergeDuplicates } from '@margin/app/library/duplicates';
import { getStore } from '../data/store';
import { loadSettings, onSettingsChange, settingsIO } from '../data/settings';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
/** Sync exists only in builds configured with a Supabase project. */
export const syncAvailable = !!(URL && KEY);

/** The session lives in the iOS keychain, readable only while the phone is unlocked. */
const keychain = {
  getItem: (k: string) => SecureStore.getItemAsync(k),
  setItem: (k: string, v: string) => SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
  removeItem: (k: string) => SecureStore.deleteItemAsync(k),
};

let sync: SyncController | null = null;
/** The controller once sync has started, for components rendered before that. */
const current = create<{ c: SyncController | null }>(() => ({ c: null }));
let ready: Promise<SyncController> | null = null;

/** Open the database and load settings: all the app needs before it can show anything. */
export async function initData(): Promise<void> {
  const store = await getStore();
  await loadSettings();
  void mergeDuplicates(store);
}

/**
 * Restore the session and start syncing, after initData. Runs in the
 * background: offline, refreshing an expired session retries for a while.
 */
export function initSync(): Promise<SyncController | null> {
  if (!syncAvailable) return Promise.resolve(null);
  ready ??= (async () => {
    const store = await getStore();
    const c = createSync({
      client: createClient(URL!, KEY!, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'margin.auth', storage: keychain },
      }),
      store,
      settings: settingsIO,
      isOnline: () => true,
    });
    sync = c;
    current.setState({ c });
    store.onLocalChange = c.changed;
    onSettingsChange((keys) => c.settingsChanged(keys));
    AppState.addEventListener('change', (s) => {
      if (s === 'active') void c.syncNow();
      else void c.flush();
    });
    await c.init();
    return c;
  })();
  return ready;
}

const signedOut: SyncState = { status: 'signed-out' };
const idle = { getState: () => signedOut, getInitialState: () => signedOut, subscribe: () => () => {} } as unknown as SyncController['state'];

export function useSync<T = SyncState>(select: (s: SyncState) => T = (s) => s as T): T {
  const c = current((x) => x.c);
  return useStore(c?.state ?? idle, select);
}

/** The controller, waiting for sync to start if a button is pressed before that. */
async function controller(): Promise<SyncController> {
  const c = sync ?? (await initSync());
  if (!c) throw new Error('This build has no cloud project configured');
  return c;
}

/** Something synced changed that the store doesn't announce. */
export const syncSoon = () => sync?.changed();
export const syncNow = async () => (await controller()).syncNow();
export const sendCode = async (email: string) => (await controller()).sendCode(email);
export const verifyCode = async (email: string, code: string) => (await controller()).verifyCode(email, code);
export const signOut = async () => (await controller()).signOut();
export const summarise = async (game: RecapRequest) => (await controller()).summarise(game);
export const deleteAccount = async () => (await controller()).deleteAccount();
