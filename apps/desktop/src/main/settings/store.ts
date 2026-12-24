import { app, safeStorage } from 'electron';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import type { SettingsPatch } from '@shared/ipc';
import type { Settings } from '@margin/core/types';
import { readLevel } from '@margin/core/level/rating';

type StoredSettings = Omit<Settings, 'hasLichessToken'>;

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
    summaries: true,
  };
}

/** Settings persisted as JSON in userData; the Lichess token is encrypted with safeStorage. */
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
        // Left by the Gemini coach, which is gone.
        const { coachPersona: _voice, llm: _model, ...kept } = raw as Partial<StoredSettings> & { coachPersona?: unknown; llm?: unknown };
        this.data = { ...this.data, ...kept, level };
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

  get(): Settings {
    return { ...this.data, hasLichessToken: existsSync(join(this.dir, 'lichess-token.bin')) };
  }

  set(patch: SettingsPatch & { enginePath?: string }): Settings {
    this.data = { ...this.data, ...patch };
    this.save();
    return this.get();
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
