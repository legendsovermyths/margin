import { app, safeStorage } from 'electron';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import type { SettingsPatch } from '@shared/ipc';
import type { Settings } from '@shared/types';

type StoredSettings = Omit<Settings, 'llm'> & { llm: Omit<Settings['llm'], 'hasKey'> };

function defaults(): StoredSettings {
  const cores = cpus().length || 4;
  return {
    enginePreset: 'balanced',
    engineThreads: Math.max(1, cores - 1),
    engineHashMb: 256,
    theme: 'study',
    boardTheme: 'olive',
    llm: { enabled: false, provider: 'gemini', model: 'gemini-2.5-flash' },
  };
}

/** Settings persisted as JSON in userData; the LLM API key is encrypted with safeStorage. */
export class SettingsStore {
  private data: StoredSettings;
  private readonly file: string;
  private readonly keyFile: string;

  constructor(dir = app.getPath('userData')) {
    this.file = join(dir, 'settings.json');
    this.keyFile = join(dir, 'llm-key.bin');
    this.data = defaults();
    try {
      if (existsSync(this.file)) {
        const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<StoredSettings>;
        this.data = { ...this.data, ...raw, llm: { ...this.data.llm, ...(raw.llm ?? {}) } };
      }
    } catch (e) {
      console.error('[settings] could not read settings, using defaults', e);
    }
  }

  get(): Settings {
    return { ...this.data, llm: { ...this.data.llm, hasKey: existsSync(this.keyFile) } };
  }

  set(patch: SettingsPatch & { enginePath?: string }): Settings {
    const { llm, ...rest } = patch;
    this.data = { ...this.data, ...rest, llm: { ...this.data.llm, ...(llm ?? {}) } };
    this.save();
    return this.get();
  }

  setApiKey(key: string | null): Settings {
    if (key === null || key.trim() === '') {
      if (existsSync(this.keyFile)) unlinkSync(this.keyFile);
    } else {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is not available on this system');
      writeFileSync(this.keyFile, safeStorage.encryptString(key.trim()), { mode: 0o600 });
    }
    return this.get();
  }

  /** Decrypted key; only ever used inside the main process. */
  getApiKey(): string | null {
    if (!existsSync(this.keyFile)) return null;
    try {
      return safeStorage.decryptString(readFileSync(this.keyFile));
    } catch {
      return null;
    }
  }

  private save(): void {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.file);
  }
}
