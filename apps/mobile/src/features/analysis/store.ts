import { useEffect } from 'react';
import { create } from 'zustand';
import type { LiveEvent } from '@margin/core/engine/types';
import type { EngineLine, MoveClass } from '@margin/core/types';
import {
  addLine,
  addMove,
  createTree,
  deleteAt,
  nodeAt,
  promoteToMainline,
  promoteVariation,
  type Path,
  type Shape,
  type TreeNode,
} from '@margin/core/analysis/tree';

export interface AnalysisSource {
  kind: 'scratch' | 'game' | 'chapter';
  /** Study and chapter being edited (autosaved). */
  studyId?: string;
  chapterId?: string;
  gameId?: string;
  title?: string;
  /** A reviewed game's mistakes, by tree node id, marked in the move tree. */
  marks?: Record<string, MoveClass>;
}

interface BoardState {
  root: TreeNode;
  path: Path;
  headers: Record<string, string>;
  orientation: 'white' | 'black';
  source: AnalysisSource;
  /** Bumped on every tree mutation so views re-render and autosave triggers. */
  version: number;
  load(root: TreeNode, opts?: { headers?: Record<string, string>; source?: AnalysisSource; path?: Path; orientation?: 'white' | 'black' }): void;
  goto(path: Path): void;
  play(uci: string): boolean;
  playLine(ucis: string[]): void;
  remove(path?: Path): void;
  promote(path: Path, toMain: boolean): void;
  setComment(text: string, path?: Path): void;
  toggleNag(nag: number, path?: Path): void;
  setShapes(shapes: Shape[]): void;
  flip(): void;
  setSource(s: AnalysisSource): void;
}

/** The analysis board's tree and cursor; the desktop's store, kept in memory for the session. */
export const useBoard = create<BoardState>((set, get) => ({
  root: createTree(),
  path: [],
  headers: {},
  orientation: 'white',
  source: { kind: 'scratch' },
  version: 0,
  load(root, opts) {
    set((s) => ({
      root,
      path: opts?.path ?? [],
      headers: opts?.headers ?? {},
      source: opts?.source ?? { kind: 'scratch' },
      orientation: opts?.orientation ?? s.orientation,
      version: s.version + 1,
    }));
  },
  goto(path) {
    if (nodeAt(get().root, path)) set({ path });
  },
  play(uci) {
    const { root, path } = get();
    const next = addMove(root, path, uci);
    if (!next) return false;
    set((s) => ({ path: next, version: s.version + 1 }));
    return true;
  },
  playLine(ucis) {
    const { root, path } = get();
    const next = addLine(root, path, ucis);
    set((s) => ({ path: next, version: s.version + 1 }));
  },
  remove(p) {
    const target = p ?? get().path;
    if (!target.length) return;
    const parent = deleteAt(get().root, target);
    const cur = get().path;
    // Move the cursor out of a deleted subtree.
    const inside = target.every((id, i) => cur[i] === id);
    set((s) => ({ path: inside ? parent : cur, version: s.version + 1 }));
  },
  promote(p, toMain) {
    if (toMain) promoteToMainline(get().root, p);
    else promoteVariation(get().root, p);
    set((s) => ({ version: s.version + 1 }));
  },
  setComment(text, p) {
    const n = nodeAt(get().root, p ?? get().path);
    if (!n) return;
    n.comment = text.trim() ? text : undefined;
    set((s) => ({ version: s.version + 1 }));
  },
  toggleNag(nag, p) {
    const target = p ?? get().path;
    const n = nodeAt(get().root, target);
    if (!n || !target.length) return;
    // Move-quality NAGs (1–6) are mutually exclusive.
    n.nags = n.nags?.includes(nag) ? n.nags.filter((x) => x !== nag) : [...(n.nags ?? []).filter((x) => x > 6), nag];
    set((s) => ({ version: s.version + 1 }));
  },
  setShapes(shapes) {
    const n = nodeAt(get().root, get().path);
    if (!n) return;
    n.shapes = shapes.length ? shapes : undefined;
    set((s) => ({ version: s.version + 1 }));
  },
  flip() {
    set((s) => ({ orientation: s.orientation === 'white' ? 'black' : 'white' }));
  },
  setSource(source) {
    set({ source });
  },
}));

export interface PracticeState {
  active: boolean;
  /** The side the user plays. */
  side: 'w' | 'b';
  /** Engine strength as UCI_Elo, or null for full strength. */
  elo: number | null;
  thinking: boolean;
  set(patch: Partial<Omit<PracticeState, 'set'>>): void;
}

export const usePractice = create<PracticeState>()((set) => ({
  active: false,
  side: 'w',
  elo: 1500,
  thinking: false,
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
