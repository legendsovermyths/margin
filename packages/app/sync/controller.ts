import type { SupabaseClient, User } from '@supabase/supabase-js';
import { createStore } from 'zustand/vanilla';
import { isSyncedSetting } from '@margin/core/sync/records';
import type { ModelTelling } from '@margin/core/story/check';
import type { StoryRequest } from '@margin/core/story/tell';
import { SyncEngine, noteSettingsChange, type SettingsIO } from './engine';
import type { SyncStore } from './store';

export type SyncStatus = 'signed-out' | 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncState {
  user?: { id: string; email?: string };
  status: SyncStatus;
  lastSyncedAt?: number;
  error?: string;
}

export interface SyncPlatform {
  client: SupabaseClient;
  store: SyncStore;
  settings: SettingsIO;
  isOnline(): boolean;
  /** Something arrived from the cloud (the tactics screen re-reads its rating). */
  onPulled?(): void;
}

const EVERY_MS = 5 * 60_000;
const AFTER_CHANGE_MS = 4_000;
const LAST_SYNC_KEY = 'sync.lastSyncedAt';

export type SyncController = ReturnType<typeof createSync>;

/**
 * Sign-in, scheduling and status for cloud sync, shared by the desktop and the
 * phone. The platform supplies the Supabase client (with its own session
 * storage), the store and how settings are read and applied.
 */
export function createSync(p: SyncPlatform) {
  const state = createStore<SyncState>(() => ({ status: 'signed-out' }));
  const sb = p.client;
  let engine: SyncEngine | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let soon: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;
  let applying = false;

  // Settings pulled from the cloud are not local changes.
  const settings: SettingsIO = {
    read: () => p.settings.read(),
    async apply(values) {
      applying = true;
      try {
        await p.settings.apply(values);
      } finally {
        applying = false;
      }
    },
  };

  function scheduleSoon(): void {
    if (!engine) return;
    clearTimeout(soon);
    soon = setTimeout(() => {
      soon = undefined;
      void syncNow();
    }, AFTER_CHANGE_MS);
  }

  /** Being put away: send what is waiting now, so the next device has it. */
  async function flush(): Promise<void> {
    if (!soon) return;
    clearTimeout(soon);
    soon = undefined;
    // A run in progress may have read its changes already.
    await running;
    await syncNow();
  }

  /** Sync now; concurrent calls share one run. */
  function syncNow(): Promise<void> {
    if (!engine) return Promise.resolve();
    const e = engine;
    running ??= (async () => {
      state.setState({ status: 'syncing', error: undefined });
      try {
        const res = await e.sync();
        const at = Date.now();
        await p.store.putMeta(LAST_SYNC_KEY, at);
        state.setState({ status: 'idle', lastSyncedAt: at });
        if (res.pulled) p.onPulled?.();
      } catch (err) {
        const offline = !p.isOnline() || /fetch|network/i.test((err as Error).message);
        state.setState({ status: offline ? 'offline' : 'error', error: offline ? undefined : (err as Error).message });
      } finally {
        running = null;
      }
    })();
    return running;
  }

  async function start(user: User): Promise<void> {
    if (engine && state.getState().user?.id === user.id) return;
    engine = new SyncEngine(p.store, sb, user.id, settings);
    const last = await p.store.getMeta<number>(LAST_SYNC_KEY);
    state.setState({ user: { id: user.id, email: user.email }, status: 'idle', lastSyncedAt: last });
    await engine.seed();
    clearInterval(timer);
    timer = setInterval(() => void syncNow(), EVERY_MS);
    await syncNow();
  }

  function stop(): void {
    engine = null;
    clearInterval(timer);
    clearTimeout(soon);
    soon = undefined;
    state.setState({ user: undefined, status: 'signed-out', error: undefined });
  }

  return {
    state,
    syncNow,
    flush,
    /** A local change to synced data was recorded. */
    changed: scheduleSoon,

    /** Settings changed on this device. */
    settingsChanged(keys: string[]): void {
      if (applying) return;
      const synced = keys.filter(isSyncedSetting);
      if (synced.length) void noteSettingsChange(p.store, synced).then(scheduleSoon);
    },

    /** Restore the saved session and follow sign-in changes. Called once at startup. */
    async init(): Promise<void> {
      sb.auth.onAuthStateChange((event, session) => {
        // Supabase asks that no other client calls run inside this callback.
        setTimeout(() => {
          if (session?.user) void start(session.user);
          else if (event === 'SIGNED_OUT') stop();
        }, 0);
      });
      const { data } = await sb.auth.getSession();
      if (data.session?.user) await start(data.session.user);
    },

    /** Ask the cloud's model how a game went (supabase/functions/summary). Throws when it can't say. */
    async summarise(game: StoryRequest): Promise<ModelTelling & { model: string }> {
      const { data, error } = await sb.functions.invoke<ModelTelling & { model: string }>('summary', { body: game });
      if (error || !data?.headline || !Array.isArray(data.sentences)) throw new Error((error as Error | null)?.message ?? 'No answer');
      return data;
    },

    /** Email a 6-digit sign-in code. The same step signs up a new address. */
    async sendCode(email: string): Promise<void> {
      const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
      if (error) throw new Error(error.message);
    },

    async verifyCode(email: string, code: string): Promise<void> {
      const { error } = await sb.auth.verifyOtp({ email, token: code.trim(), type: 'email' });
      if (error) throw new Error(error.message);
    },

    /** Sign out on this device; local data stays. */
    async signOut(): Promise<void> {
      await sb.auth.signOut({ scope: 'local' });
      stop();
    },

    /** Delete the account and everything stored for it in the cloud. Local data stays. */
    async deleteAccount(): Promise<void> {
      const { error } = await sb.rpc('delete_my_account');
      if (error) throw new Error(error.message);
      await sb.auth.signOut({ scope: 'local' });
      stop();
    },
  };
}
