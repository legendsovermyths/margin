import { app, safeStorage } from 'electron';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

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
