import { useEffect } from 'react';
import { create } from 'zustand';
import type { LiveEvent } from '@margin/core/engine/types';
import type { EngineLine } from '@margin/core/types';
import type { PlayGoal } from '@margin/app/analysis/practise';
import type { Path, TreeNode } from '@margin/core/analysis/tree';

export * from '@margin/app/analysis/board';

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

export const ELO_CHOICES: (number | null)[] = [1320, 1500, 1800, 2100, 2400, 2700, null];

/** How many main-line moves `path` follows before leaving it. */
export function mainlinePly(root: TreeNode, path: Path): number {
  let n = root;
  let i = 0;
  for (const id of path) {
    if (n.children[0]?.id !== id) break;
    n = n.children[0];
    i++;
  }
  return i;
}

/** Sheets open over the board (a note, what it shows, loading a game); the board keeps analysing under them. */
export const useSheets = create<{ open: number }>(() => ({ open: 0 }));

export function useBoardSheet(): void {
  useEffect(() => {
    useSheets.setState((st) => ({ open: st.open + 1 }));
    return () => useSheets.setState((st) => ({ open: st.open - 1 }));
  }, []);
}

/**
 * What the board's engines see now: the live analysis and the threat. The
 * board owns the engines; the panels sheet over it reads them from here.
 */
export interface LiveState {
  ev?: LiveEvent;
  threat: { line?: EngineLine; fen?: string; unavailable?: boolean };
}

export const useLive = create<LiveState>(() => ({ threat: {} }));
