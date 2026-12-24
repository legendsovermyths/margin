import { app, safeStorage } from 'electron';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import type { SettingsPatch } from '@shared/ipc';
import { DEFAULT_LLM_MODEL, type LlmProvider, type Settings } from '@margin/core/types';
import { readLevel } from '@margin/core/level/rating';
import { parseServiceAccount } from '../llm/vertexAuth';

type StoredSettings = Omit<Settings, 'llm'> & { llm: Pick<Settings['llm'], 'enabled' | 'provider' | 'model'> };

/** Environment variable holding a service-account JSON; honoured when nothing is stored. */
export const SERVICE_ACCOUNT_ENV = 'VERTEX_AI_SERVICE_ACCOUNT';

function defaults(): StoredSettings {
  const cores = cpus().length || 4;
  return {
    enginePreset: 'balanced',
    engineThreads: Math.max(1, cores - 1),
    engineHashMb: 256,
    theme: 'study',
    boardTheme: 'green',
    pieceSet: 'margin',
    sound: true,
    level: 'auto',
    tryFirst: true,
    stopAt: 'key',
    notes: 'full',
    readAloud: false,
    llm: { enabled: false, provider: 'vertex', model: DEFAULT_LLM_MODEL },
  };
}

/** Settings persisted as JSON in userData; LLM credentials are encrypted with safeStorage. */
export class SettingsStore {
  private data: StoredSettings;
  private readonly file: string;
  private readonly dir: string;

  constructor(dir = app.getPath('userData')) {
    this.dir = dir;
    this.file = join(dir, 'settings.json');
    this.data = defaults();
    try {
      if (existsSync(this.file)) {
        const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<StoredSettings>;
        const level = readLevel(raw.level, (raw as { ratingAware?: boolean }).ratingAware);
        // The coach's voices are gone.
        const { coachPersona: _voice, ...kept } = raw as Partial<StoredSettings> & { coachPersona?: unknown };
        this.data = { ...this.data, ...kept, level, llm: { ...this.data.llm, ...(raw.llm ?? {}) } };
        // Olive was the default before the green board; move those who never chose to green, once.
        const r = raw as Partial<StoredSettings> & { boardsV2?: boolean };
        if (!r.boardsV2 && r.boardTheme === 'olive') this.data.boardTheme = 'green';
        (this.data as StoredSettings & { boardsV2?: boolean }).boardsV2 = true;
        // Likewise for the Margin piece set replacing cburnett as the default.
        const rp = raw as Partial<StoredSettings> & { piecesV2?: boolean };
        if (!rp.piecesV2 && rp.pieceSet === 'cburnett') this.data.pieceSet = 'margin';
        (this.data as StoredSettings & { piecesV2?: boolean }).piecesV2 = true;
      }
    } catch (e) {
      console.error('[settings] could not read settings, using defaults', e);
    }
  }

  private keyFile(provider: LlmProvider): string {
    return join(this.dir, provider === 'vertex' ? 'vertex-service-account.bin' : 'llm-key.bin');
  }

  get(): Settings {
    const provider = this.data.llm.provider;
    const stored = existsSync(this.keyFile(provider));
    const env = provider === 'vertex' && !stored && !!process.env[SERVICE_ACCOUNT_ENV];
    let project: string | undefined;
    if (provider === 'vertex' && (stored || env)) {
      try {
        project = parseServiceAccount(this.getApiKey() ?? '').project_id;
      } catch {
        project = undefined;
      }
    }
    return {
      ...this.data,
      hasLichessToken: existsSync(join(this.dir, 'lichess-token.bin')),
      llm: { ...this.data.llm, hasKey: stored || env, keySource: stored ? 'stored' : env ? 'env' : undefined, project },
    };
  }

  set(patch: SettingsPatch & { enginePath?: string }): Settings {
    const { llm, ...rest } = patch;
    this.data = { ...this.data, ...rest, llm: { ...this.data.llm, ...(llm ?? {}) } };
    this.save();
    return this.get();
  }

  /** Store the credential for the selected provider (validated), or remove it with null. */
  setApiKey(key: string | null): Settings {
    const provider = this.data.llm.provider;
    const file = this.keyFile(provider);
    if (key === null || key.trim() === '') {
      if (existsSync(file)) unlinkSync(file);
      return this.get();
    }
    const value = key.trim();
    if (provider === 'vertex') parseServiceAccount(value);
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is not available on this system');
    writeFileSync(file, safeStorage.encryptString(value), { mode: 0o600 });
    return this.get();
  }

  /** Decrypted credential for the selected provider; only ever used inside the main process. */
  getApiKey(): string | null {
    const provider = this.data.llm.provider;
    const file = this.keyFile(provider);
    if (existsSync(file)) {
      try {
        return safeStorage.decryptString(readFileSync(file));
      } catch {
        return null;
      }
    }
    if (provider === 'vertex') return process.env[SERVICE_ACCOUNT_ENV] ?? null;
    return null;
  }

  setLichessToken(token: string | null): Settings {
    const file = join(this.dir, 'lichess-token.bin');
    if (!token?.trim()) {
      if (existsSync(file)) unlinkSync(file);
    } else {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is not available on this system');
      writeFileSync(file, safeStorage.encryptString(token.trim()), { mode: 0o600 });
    }
    return this.get();
  }

  getLichessToken(): string | null {
    const file = join(this.dir, 'lichess-token.bin');
    if (!existsSync(file)) return null;
    try {
      return safeStorage.decryptString(readFileSync(file));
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
