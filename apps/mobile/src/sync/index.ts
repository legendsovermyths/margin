import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { createClient } from '@supabase/supabase-js';
import { create, useStore } from 'zustand';
import { createSync, type SyncController, type SyncState } from '@margin/app/sync/controller';
import { getStore } from '../data/store';
import { loadSettings, onSettingsChange, settingsIO } from '../data/settings';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
/** Sync exists only in builds configured with a Supabase project. */
export const syncAvailable = !!(URL && KEY);

const CALLBACK = 'margin://auth/callback';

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
  await getStore();
  await loadSettings();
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
        auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'margin.auth', storage: keychain },
      }),
      store,
      settings: settingsIO,
      redirectTo: CALLBACK,
      isOnline: () => true,
    });
    sync = c;
    current.setState({ c });
    store.onLocalChange = c.changed;
    onSettingsChange((keys) => c.settingsChanged(keys));
    // Email links open the app through margin://auth/callback.
    Linking.addEventListener('url', ({ url }) => {
      if (url.startsWith(CALLBACK)) void c.finishRedirect(url);
    });
    const initial = await Linking.getInitialURL();
    if (initial?.startsWith(CALLBACK)) await c.finishRedirect(initial);
    AppState.addEventListener('change', (s) => {
      if (s === 'active') void c.syncNow();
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

export const syncNow = async () => (await controller()).syncNow();
export const sendCode = async (email: string) => (await controller()).sendCode(email);
export const verifyCode = async (email: string, code: string) => (await controller()).verifyCode(email, code);
export const signOut = async () => (await controller()).signOut();
export const deleteAccount = async () => (await controller()).deleteAccount();

/** Google in the system sign-in sheet; it returns to margin://auth/callback. */
export async function signInWithGoogle(): Promise<void> {
  const c = await controller();
  const res = await WebBrowser.openAuthSessionAsync(await c.oauthUrl('google'), CALLBACK);
  if (res.type === 'success') await c.finishRedirect(res.url);
}

export const appleSignInAvailable = () => AppleAuthentication.isAvailableAsync();

/** Native Sign in with Apple; Supabase checks the token against the hashed nonce. */
export async function signInWithApple(): Promise<void> {
  const nonce = Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  try {
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
    if (!cred.identityToken) throw new Error('Apple did not return a sign-in token');
    await (await controller()).signInWithIdToken('apple', cred.identityToken, nonce);
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return;
    throw e;
  }
}
