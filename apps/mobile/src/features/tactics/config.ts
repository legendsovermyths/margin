import { isMode, type PracticeMode } from '@margin/app/trainer/practice';
import type { RushKind } from '@margin/core/trainer/puzzles';

/**
 * The trainer's choices, in exactly the desktop's shape (its zustand store
 * 'margin.tactics.config'), synced as the setting 'tactics.config' so a choice
 * made on one device applies on the other.
 */
export interface TrainerConfig {
  /** What Practice is set to. */
  mode: PracticeMode;
  /** 'match' follows your rating; otherwise a level id or 'custom'. */
  level: string;
  custom: [number, number];
  themes: string[];
  rated: boolean;
  autoNext: boolean;
  rushKind: RushKind;
  /** Drill one pattern in a rush; empty for a mix. */
  rushTheme: string;
  setSize: number;
  /** Days a week you mean to train. */
  weeklyGoal: number;
  /** Fetch and review your newest games when Puzzles opens. */
  newGames: boolean;
}

export const DEFAULT_CONFIG: TrainerConfig = {
  mode: 'bank',
  level: 'match',
  custom: [1200, 1800],
  themes: [],
  rated: true,
  autoNext: false,
  rushKind: '3',
  rushTheme: '',
  setSize: 20,
  weeklyGoal: 4,
  newGames: true,
};

/** The synced value over the defaults; fields of the wrong type fall back to the default. */
export function readConfig(value: unknown): TrainerConfig {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof TrainerConfig, unknown>>;
  const d = DEFAULT_CONFIG;
  const custom = Array.isArray(v.custom) && v.custom.length === 2 && v.custom.every((n) => typeof n === 'number') ? (v.custom as [number, number]) : d.custom;
  return {
    mode: isMode(v.mode) ? v.mode : d.mode,
    level: typeof v.level === 'string' ? v.level : d.level,
    custom,
    themes: Array.isArray(v.themes) ? v.themes.filter((t): t is string => typeof t === 'string') : d.themes,
    rated: typeof v.rated === 'boolean' ? v.rated : d.rated,
    autoNext: typeof v.autoNext === 'boolean' ? v.autoNext : d.autoNext,
    rushKind: v.rushKind === '3' || v.rushKind === '5' || v.rushKind === 'open' ? v.rushKind : d.rushKind,
    rushTheme: typeof v.rushTheme === 'string' ? v.rushTheme : d.rushTheme,
    setSize: typeof v.setSize === 'number' ? v.setSize : d.setSize,
    weeklyGoal: typeof v.weeklyGoal === 'number' ? v.weeklyGoal : d.weeklyGoal,
    newGames: typeof v.newGames === 'boolean' ? v.newGames : d.newGames,
  };
}

/** The config with `patch` applied, keeping any fields another device added. */
export function patchConfig(value: unknown, patch: Partial<TrainerConfig>): Record<string, unknown> {
  const extra = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return { ...extra, ...readConfig(value), ...patch };
}
