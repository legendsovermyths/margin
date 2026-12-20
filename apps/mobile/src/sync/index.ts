import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import * as Linking from 'expo-linking';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { createClient } from '@supabase/supabase-js';
import { useStore } from 'zustand';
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
let ready: Promise<SyncController> | null = null;

/** Called once at startup: opens the database, loads settings and restores the session. */
export function initSync(): Promise<SyncController | null> {
  if (!syncAvailable) return loadSettings().then(() => null);
  ready ??= (async () => {
    const store = await getStore();
    await loadSettings();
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
  return useStore(sync?.state ?? idle, select);
}

function controller(): SyncController {
  if (!sync) throw new Error('Sync is not ready');
  return sync;
}

export const syncNow = () => controller().syncNow();
export const sendCode = (email: string) => controller().sendCode(email);
export const verifyCode = (email: string, code: string) => controller().verifyCode(email, code);
export const signOut = () => controller().signOut();
export const deleteAccount = () => controller().deleteAccount();

/** Google in the system sign-in sheet; it returns to margin://auth/callback. */
export async function signInWithGoogle(): Promise<void> {
  const c = controller();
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
    await controller().signInWithIdToken('apple', cred.identityToken, nonce);
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return;
    throw e;
  }
}
