import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  addLine,
  addMove,
  createTree,
  deleteAt,
  mainlinePath,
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
  setComment(text: string): void;
  toggleNag(nag: number): void;
  setShapes(shapes: Shape[]): void;
  flip(): void;
  setSource(s: AnalysisSource): void;
}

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
  setComment(text) {
    const n = nodeAt(get().root, get().path);
    if (!n) return;
    n.comment = text.trim() ? text : undefined;
    set((s) => ({ version: s.version + 1 }));
  },
  toggleNag(nag) {
    const n = nodeAt(get().root, get().path);
    if (!n || !get().path.length) return;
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

export function currentNode(): TreeNode {
  const { root, path } = useBoard.getState();
  return nodeAt(root, path) ?? root;
}

export function nextPath(root: TreeNode, path: Path): Path | undefined {
  const n = nodeAt(root, path);
  const c = n?.children[0];
  return c ? [...path, c.id] : undefined;
}

export { mainlinePath };

/** Which parts of the board are shown. Persisted per user. */
export interface ViewToggles {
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
  set(patch: Partial<Omit<PracticeState, 'set'>>): void;
}

export const usePractice = create<PracticeState>()((set) => ({
  active: false,
  side: 'w',
  elo: 1500,
  thinking: false,
  set: (patch) => set(patch),
}));
