import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  addLine,
  addMove,
  createTree,
  deleteAt,
  forkPath,
  mainlinePath,
  nodeAt,
  promoteToMainline,
  promoteVariation,
  type Path,
  type Shape,
  type TreeNode,
} from '@margin/core/analysis/tree';
import type { EarlierMove } from '@margin/core/explain/explainMove';
import { emptyHistory, record, redo, undo, type History } from '@margin/core/analysis/history';

export interface AnalysisSource {
  kind: 'scratch' | 'game' | 'chapter';
  /** Study and chapter being edited (autosaved). */
  studyId?: string;
  chapterId?: string;
  gameId?: string;
  title?: string;
}

/** Everything undo brings back. Trees are never edited in place, so old ones stay valid. */
interface Snapshot {
  root: TreeNode;
  path: Path;
  headers: Record<string, string>;
  source: AnalysisSource;
  orientation: 'white' | 'black';
}

interface BoardState extends Snapshot {
  /** Bumped on every tree change so views re-render and autosave triggers. */
  version: number;
  history: History<Snapshot>;
  load(root: TreeNode, opts?: { headers?: Record<string, string>; source?: AnalysisSource; path?: Path; orientation?: 'white' | 'black' }): void;
  goto(path: Path): void;
  play(uci: string): boolean;
  playLine(ucis: string[], from?: Path): void;
  /** Add several lines after `from` in one step, staying at the current move. */
  addLines(from: Path, lines: string[][]): void;
  remove(path?: Path): void;
  promote(path: Path, toMain: boolean): void;
  setComment(text: string, path?: Path): void;
  toggleNag(nag: number): void;
  setShapes(shapes: Shape[]): void;
  undo(): void;
  redo(): void;
  flip(): void;
  setSource(s: AnalysisSource): void;
}

const snapshot = (s: Snapshot): Snapshot => ({ root: s.root, path: s.path, headers: s.headers, source: s.source, orientation: s.orientation });

/** Walk `ucis` from `path` as far as the tree has them; `rest` is what it doesn't have. */
function follow(root: TreeNode, path: Path, ucis: readonly string[]): { path: Path; rest: string[] } {
  let known = path;
  for (let i = 0; i < ucis.length; i++) {
    const c = nodeAt(root, known)?.children.find((x) => x.uci === ucis[i]);
    if (!c) return { path: known, rest: ucis.slice(i) };
    known = [...known, c.id];
  }
  return { path: known, rest: [] };
}

export const useBoard = create<BoardState>((set, get) => {
  /** Edit a copy of the tree at any node along `path`, remembering the current one. */
  const edit = (path: Path, change: (root: TreeNode) => Path | void, tag?: string) => {
    const root = forkPath(get().root, path);
    const next = change(root);
    set((s) => ({ root, path: next ?? s.path, version: s.version + 1, history: record(s.history, snapshot(s), tag) }));
  };
  const restore = (step: ReturnType<typeof undo<Snapshot>>) => {
    if (!step) return;
    set((s) => ({
      ...step.state,
      // Flipping the board isn't an edit; only going back to another board turns it.
      orientation: step.state.source === s.source ? s.orientation : step.state.orientation,
      history: step.history,
      version: s.version + 1,
    }));
  };
  return {
    root: createTree(),
    path: [],
    headers: {},
    orientation: 'white',
    source: { kind: 'scratch' },
    version: 0,
    history: emptyHistory(),
    load(root, opts) {
      set((s) => ({
        root,
        path: opts?.path ?? [],
        headers: opts?.headers ?? {},
        source: opts?.source ?? { kind: 'scratch' },
        orientation: opts?.orientation ?? s.orientation,
        version: s.version + 1,
        // An untouched empty board isn't worth going back to.
        history: s.root.children.length || s.source.kind !== 'scratch' || s.history.past.length ? record(s.history, snapshot(s)) : s.history,
      }));
    },
    goto(path) {
      if (nodeAt(get().root, path)) set({ path });
    },
    play(uci) {
      const { root, path } = get();
      const probe = forkPath(root, path);
      const next = addMove(probe, path, uci);
      if (!next) return false;
      if (nodeAt(root, next)) set({ path: next });
      else edit(path, (r) => addMove(r, path, uci));
      return true;
    },
    playLine(ucis, from) {
      const { path: known, rest } = follow(get().root, from ?? get().path, ucis);
      if (!rest.length) set({ path: known });
      else edit(known, (r) => addLine(r, known, rest));
    },
    addLines(from, lines) {
      const before = get().root;
      let root = before;
      for (const line of lines) {
        const { path: known, rest } = follow(root, from, line);
        if (!rest.length) continue;
        root = forkPath(root, known);
        addLine(root, known, rest);
      }
      if (root !== before) set((s) => ({ root, version: s.version + 1, history: record(s.history, snapshot(s)) }));
    },
    remove(p) {
      const target = p ?? get().path;
      if (!target.length) return;
      const cur = get().path;
      // Move the cursor out of a deleted subtree.
      const inside = target.every((id, i) => cur[i] === id);
      edit(target, (r) => {
        const parent = deleteAt(r, target);
        return inside ? parent : cur;
      });
    },
    promote(p, toMain) {
      edit(p, (r) => (toMain ? promoteToMainline(r, p) : promoteVariation(r, p)));
    },
    setComment(text, p) {
      const path = p ?? get().path;
      const n = nodeAt(get().root, path);
      const comment = text.trim() ? text : undefined;
      if (!n || n.comment === comment) return;
      edit(path, (r) => void (nodeAt(r, path)!.comment = comment), `comment:${path.join('/')}`);
    },
    toggleNag(nag) {
      const { path } = get();
      if (!path.length) return;
      edit(path, (r) => {
        const n = nodeAt(r, path)!;
        // Move-quality NAGs (1–6) are mutually exclusive.
        n.nags = n.nags?.includes(nag) ? n.nags.filter((x) => x !== nag) : [...(n.nags ?? []).filter((x) => x > 6), nag];
      });
    },
    setShapes(shapes) {
      const { path } = get();
      edit(path, (r) => void (nodeAt(r, path)!.shapes = shapes.length ? shapes : undefined));
    },
    undo() {
      restore(undo(get().history, snapshot(get())));
    },
    redo() {
      restore(redo(get().history, snapshot(get())));
    },
    flip() {
      set((s) => ({ orientation: s.orientation === 'white' ? 'black' : 'white' }));
    },
    setSource(source) {
      // Saving or renaming applies to the board's earlier states too, so undo doesn't detach it from its study.
      const moved = (x: Snapshot) => (x.source === get().source ? { ...x, source } : x);
      set((s) => ({ source, history: { ...s.history, past: s.history.past.map(moved), future: s.history.future.map(moved) } }));
    },
  };
});

/** A line looked at on the board without becoming part of the analysis. */
export interface PreviewLine {
  /** The move the line starts after. */
  base: Path;
  ucis: string[];
  /** How many of its moves are on the board (1 or more). */
  at: number;
}

interface PreviewState {
  /** Stays until the user leaves it. */
  pinned?: PreviewLine;
  /** Follows the pointer, over whatever is pinned. */
  hover?: PreviewLine;
  pin(line: PreviewLine): void;
  setHover(line?: PreviewLine): void;
  /** Step through the pinned line. Stepping back past its first move leaves it. */
  step(dir: 1 | -1): void;
  clear(): void;
}

export const usePreview = create<PreviewState>((set) => ({
  pin: (pinned) => set({ pinned, hover: undefined }),
  setHover: (hover) => set({ hover }),
  step: (dir) =>
    set(({ pinned }) => {
      if (!pinned) return {};
      const at = pinned.at + dir;
      return { pinned: at < 1 ? undefined : { ...pinned, at: Math.min(at, pinned.ucis.length) }, hover: undefined };
    }),
  clear: () => set({ pinned: undefined, hover: undefined }),
}));

// A preview belongs to the board it was opened from.
useBoard.subscribe((s, prev) => {
  if (s.root !== prev.root || s.path !== prev.path) usePreview.getState().clear();
});

/** Add the previewed moves to the analysis, up to the one on the board. */
export function keepPreview(): void {
  const { pinned, clear } = usePreview.getState();
  if (!pinned) return;
  useBoard.getState().playLine(pinned.ucis.slice(0, pinned.at), pinned.base);
  clear();
}

export const MAX_COMPARED = 3;

/** Moves being weighed against each other from one position. */
export interface CompareSet {
  /** The position: a move of the tree, then any previewed moves. */
  base: Path;
  prefix: string[];
  fen: string;
  earlier: EarlierMove[];
  moves: string[];
}

interface CompareState {
  set?: CompareSet;
  start(set: CompareSet): void;
  add(uci: string): void;
  drop(uci: string): void;
  close(): void;
}

export const useCompare = create<CompareState>((set) => ({
  start: (s) => set({ set: s }),
  add: (uci) => set(({ set: s }) => (s && s.moves.length < MAX_COMPARED && !s.moves.includes(uci) ? { set: { ...s, moves: [...s.moves, uci] } } : {})),
  drop: (uci) => set(({ set: s }) => ({ set: s && s.moves.length > 1 ? { ...s, moves: s.moves.filter((m) => m !== uci) } : undefined })),
  close: () => set({ set: undefined }),
}));

// Another board has nothing to compare yet. (Only loading a board replaces its headers.)
useBoard.subscribe((s, prev) => {
  if (s.headers !== prev.headers) useCompare.getState().close();
});

/** Explore: engine, notes, openings. Understand: what the move on the board does. */
export const useMode = create<{ mode: 'explore' | 'understand'; set(mode: 'explore' | 'understand'): void }>((set) => ({
  mode: 'explore',
  set: (mode) => set({ mode }),
}));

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
