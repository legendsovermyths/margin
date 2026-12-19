import { app, BrowserWindow, safeStorage, shell } from 'electron';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

/** Supabase project the build was configured with (public values); sync is off without them. */
export const SUPABASE_URL: string | undefined = import.meta.env.VITE_SUPABASE_URL || undefined;

const PROTOCOL = 'margin';
export const AUTH_CALLBACK = `${PROTOCOL}://auth/callback`;

/**
 * The sign-in session (Supabase keeps it as a few string entries), encrypted with
 * the OS keychain through safeStorage. Without encryption nothing is written, so
 * the session lasts only until the app quits.
 */
export class AuthStorage {
  private readonly file = join(app.getPath('userData'), 'auth.bin');
  private cache: Record<string, string> | null = null;

  private load(): Record<string, string> {
    if (this.cache) return this.cache;
    this.cache = {};
    try {
      if (existsSync(this.file) && safeStorage.isEncryptionAvailable()) {
        this.cache = JSON.parse(safeStorage.decryptString(readFileSync(this.file))) as Record<string, string>;
      }
    } catch (e) {
      console.warn('[auth] could not read the saved session:', (e as Error).message);
    }
    return this.cache;
  }

  private save(): void {
    if (!safeStorage.isEncryptionAvailable()) return;
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, safeStorage.encryptString(JSON.stringify(this.cache ?? {})), { mode: 0o600 });
    renameSync(tmp, this.file);
  }

  get(key: string): string | null {
    return this.load()[key] ?? null;
  }
  set(key: string, value: string): void {
    this.load()[key] = value;
    this.save();
  }
  remove(key: string): void {
    delete this.load()[key];
    this.save();
  }
}

/** Only Supabase's own sign-in page may be opened for sign-in. */
export function isSignInUrl(url: string): boolean {
  if (!SUPABASE_URL) return false;
  try {
    const u = new URL(url);
    const base = new URL(SUPABASE_URL);
    return u.origin === base.origin && u.pathname === '/auth/v1/authorize';
  } catch {
    return false;
  }
}

export async function openSignIn(url: string): Promise<void> {
  if (!isSignInUrl(url)) throw new Error('Not a sign-in address');
  await shell.openExternal(url);
}

/**
 * Register margin:// so the browser can hand the sign-in back to the app.
 * Must run before app ready. Returns false when another instance already runs
 * (that instance receives the link and this one should quit).
 */
export function registerDeepLinks(): boolean {
  if (process.defaultApp && process.argv[1]) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [process.argv[1]]);
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL);
  }
  // Tests launch several isolated copies; they never use deep links.
  if (process.env.MARGIN_USER_DATA) return true;
  if (!app.requestSingleInstanceLock()) return false;

  const deliver = (url: string | undefined) => {
    if (!url?.startsWith(AUTH_CALLBACK)) return;
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) {
      pending = url;
      return;
    }
    if (win.isMinimized()) win.restore();
    win.focus();
    win.webContents.send('auth:callback', url);
  };
  // macOS delivers the link as an event; Windows and Linux start a second instance with it.
  app.on('open-url', (e, url) => {
    e.preventDefault();
    deliver(url);
  });
  app.on('second-instance', (_e, argv) => deliver(argv.find((a) => a.startsWith(`${PROTOCOL}://`))));
  deliver(process.argv.find((a) => a.startsWith(`${PROTOCOL}://`)));
  return true;
}

let pending: string | undefined;

/** A sign-in link that arrived before the window existed. */
export function takePendingCallback(): string | undefined {
  const p = pending;
  pending = undefined;
  return p;
}
