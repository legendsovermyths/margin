import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { PlayGoal } from '@margin/app/analysis/practise';
import { DEFAULT_TOOLS, type BoardTools } from '@margin/app/analysis/viewOptions';
import { DEFAULT_FILTERS, type ExplorerFilters } from '@margin/core/openings/filters';

export * from '@margin/app/analysis/board';

/** Which parts of the board are shown. Persisted per user. */
export interface ViewToggles extends ExplorerFilters, BoardTools {
  engine: boolean;
  lines: number;
  /** Stop searching at this depth (0 = never). */
  depthCap: number;
  arrows: boolean;
  evalBar: boolean;
  threat: boolean;
  explorer: boolean;
  explorerDb: 'masters' | 'lichess';
  tablebase: boolean;
  comments: boolean;
  coordinates: boolean;
  set(patch: Partial<Omit<ViewToggles, 'set'>>): void;
}

export const useView = create<ViewToggles>()(
  persist(
    (set) => ({
      engine: true,
      lines: 3,
      depthCap: 0,
      arrows: true,
      evalBar: true,
      threat: false,
      explorer: true,
      explorerDb: 'masters',
      tablebase: true,
      comments: true,
      coordinates: true,
      ...DEFAULT_FILTERS,
      ...DEFAULT_TOOLS,
      set: (patch) => set(patch),
    }),
    { name: 'margin.analysis.view' },
  ),
);

export interface PracticeState {
  active: boolean;
  /** The side the user plays. */
  side: 'w' | 'b';
  /** Engine strength as UCI_Elo, or null for full strength. */
  elo: number | null;
  thinking: boolean;
  goal: PlayGoal;
  set(patch: Partial<Omit<PracticeState, 'set'>>): void;
}

export const usePractice = create<PracticeState>()((set) => ({
  active: false,
  side: 'w',
  elo: 1500,
  thinking: false,
  goal: 'none',
  set: (patch) => set(patch),
}));
