import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { create } from 'zustand';
import { SYNCED_PREFERENCES, SYNCED_SETTINGS, isSyncedSetting, type SyncedSettingKey } from '@margin/core/sync/records';
import type { SettingsPatch } from '@shared/ipc';
import { db } from '../db/schema';
import { onSettingsChange, useApp } from '../lib/appState';
import { useView } from '../features/analysis/store';
import { useTrainerConfig } from '../features/tactics/store';
import { SyncEngine, noteSettingsChange, type SettingsIO } from '@margin/app/sync/engine';
import { dexieSyncStore } from './store';
import { installTracking } from './tracking';

const URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
/** Sync exists only in builds configured with a Supabase project. */
export const syncAvailable = !!(URL && KEY);

const CALLBACK = 'margin://auth/callback';
const EVERY_MS = 5 * 60_000;
const AFTER_CHANGE_MS = 4_000;

export type SyncStatus = 'signed-out' | 'idle' | 'syncing' | 'offline' | 'error';

interface SyncState {
  user?: { id: string; email?: string };
  status: SyncStatus;
  lastSyncedAt?: number;
  error?: string;
}

export const useSync = create<SyncState>(() => ({ status: 'signed-out' }));

let client: SupabaseClient | null = null;
function sb(): SupabaseClient {
  client ??= createClient(URL!, KEY!, {
    auth: {
      flowType: 'pkce',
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
  });
  return client;
}

// ---------- Settings and preferences ----------

const PREF_STORES = {
  'tactics.config': useTrainerConfig,
  'analysis.view': useView,
} as const;

/** Data fields of a zustand store (its functions are not preferences). */
function dataOf(state: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(state).filter(([, v]) => typeof v !== 'function'));
}

let applying = false;
const store = dexieSyncStore(db);

const settingsIO: SettingsIO = {
  async read() {
    const s = (await window.margin.settings.get()) as unknown as Record<string, unknown>;
    const out: Partial<Record<SyncedSettingKey, unknown>> = {};
    for (const k of SYNCED_SETTINGS) if (s[k] !== undefined) out[k] = s[k];
    for (const k of SYNCED_PREFERENCES) out[k] = dataOf(PREF_STORES[k].getState());
    return out;
  },
  async apply(values) {
    applying = true;
    try {
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(values)) {
        if (k === 'tactics.config') useTrainerConfig.setState(v as never);
        else if (k === 'analysis.view') useView.setState(v as never);
        else if (isSyncedSetting(k)) patch[k] = v;
      }
      if (Object.keys(patch).length) await useApp.getState().update(patch as SettingsPatch, { fromSync: true });
    } finally {
      applying = false;
    }
  },
};

/** A setting changed on this device. */
function settingsChanged(keys: string[]): void {
  if (!syncAvailable || applying) return;
  const synced = keys.filter(isSyncedSetting);
  if (synced.length) void noteSettingsChange(store, synced).then(scheduleSoon);
}

// ---------- Scheduling ----------

let engine: SyncEngine | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
let soon: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null;

function scheduleSoon(): void {
  if (!engine) return;
  clearTimeout(soon);
  soon = setTimeout(() => void syncNow(), AFTER_CHANGE_MS);
}

/** Sync now; concurrent calls share one run. */
export function syncNow(): Promise<void> {
  if (!engine) return Promise.resolve();
  running ??= (async () => {
    useSync.setState({ status: 'syncing', error: undefined });
    try {
      const res = await engine!.sync();
      const at = Date.now();
      await db.meta.put({ key: 'sync.lastSyncedAt', value: at });
      useSync.setState({ status: 'idle', lastSyncedAt: at });
      // Pulled settings are applied as they arrive; the rating is re-read by the tactics screen on its next puzzle.
      if (res.pulled) window.dispatchEvent(new CustomEvent('margin:synced'));
    } catch (e) {
      const offline = !navigator.onLine || /fetch|network/i.test((e as Error).message);
      useSync.setState({ status: offline ? 'offline' : 'error', error: offline ? undefined : (e as Error).message });
    } finally {
      running = null;
    }
  })();
  return running;
}

async function start(user: User): Promise<void> {
  if (engine && useSync.getState().user?.id === user.id) return;
  engine = new SyncEngine(store, sb(), user.id, settingsIO);
  const last = (await db.meta.get('sync.lastSyncedAt'))?.value as number | undefined;
  useSync.setState({ user: { id: user.id, email: user.email }, status: 'idle', lastSyncedAt: last });
  await engine.seed();
  clearInterval(timer);
  timer = setInterval(() => void syncNow(), EVERY_MS);
  await syncNow();
}

function stop(): void {
  engine = null;
  clearInterval(timer);
  clearTimeout(soon);
  useSync.setState({ user: undefined, status: 'signed-out', error: undefined });
}

/** Called once at startup. */
export async function initSync(): Promise<void> {
  if (!syncAvailable) return;
  installTracking(db, scheduleSoon);
  onSettingsChange(settingsChanged);
  for (const [key, store] of Object.entries(PREF_STORES)) {
    store.subscribe(() => {
      if (!applying) settingsChanged([key]);
    });
  }
  sb().auth.onAuthStateChange((event, session) => {
    // Supabase asks that no other client calls run inside this callback.
    setTimeout(() => {
      if (session?.user) void start(session.user);
      else if (event === 'SIGNED_OUT') stop();
    }, 0);
  });
  window.margin.auth.onCallback((url) => void finishBrowserSignIn(url));
  const pending = await window.margin.auth.pendingCallback();
  if (pending) await finishBrowserSignIn(pending);
  window.addEventListener('online', () => void syncNow());
  const { data } = await sb().auth.getSession();
  if (data.session?.user) await start(data.session.user);
}

// ---------- Sign-in ----------

/**
 * Email a sign-in link, which also carries a code when the project's email template shows one.
 * The link comes back through margin://auth/callback on this computer.
 */
export async function sendCode(email: string): Promise<void> {
  const { error } = await sb().auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: CALLBACK } });
  if (error) throw new Error(error.message);
}

export async function verifyCode(email: string, code: string): Promise<void> {
  const { error } = await sb().auth.verifyOtp({ email, token: code.trim(), type: 'email' });
  if (error) throw new Error(error.message);
}

/** Sign in with Google in the browser; it comes back through margin://auth/callback. */
export async function signInWithGoogle(): Promise<void> {
  const { data, error } = await sb().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: CALLBACK, skipBrowserRedirect: true } });
  if (error || !data.url) throw new Error(error?.message ?? 'Could not start Google sign-in');
  await window.margin.auth.openSignIn(data.url);
}

async function finishBrowserSignIn(url: string): Promise<void> {
  const params = new globalThis.URL(url).searchParams;
  const code = params.get('code');
  if (!code) {
    useSync.setState({ status: 'error', error: params.get('error_description') ?? 'Sign-in was cancelled' });
    return;
  }
  const { error } = await sb().auth.exchangeCodeForSession(code);
  // The link only works where it was asked for: the proof of that is stored on this computer.
  if (error) useSync.setState({ status: 'error', error: /verifier|code challenge/i.test(error.message) ? 'Open the link on the computer where you asked for it' : error.message });
}

/** Sign out on this device; local data stays. */
export async function signOut(): Promise<void> {
  await sb().auth.signOut({ scope: 'local' });
  stop();
}

/** Delete the account and everything stored for it in the cloud. Local data stays. */
export async function deleteAccount(): Promise<void> {
  const { error } = await sb().rpc('delete_my_account');
  if (error) throw new Error(error.message);
  await signOut();
}
