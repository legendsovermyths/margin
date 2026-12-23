import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { highlight, inspectSquare, type Highlights, type Inspection } from '@margin/core/analysis/inspect';
import { countNodes, mainlinePath, moveNumberOf, nodeAt, nodesOn, type Path, type SavedEval, type TreeNode } from '@margin/core/analysis/tree';
import { fenKey } from '@margin/core/chess/position';
import { formatEval, lineWinWhite } from '@margin/core/maths/winprob';
import { ENGINE_PRESETS, type EngineEval, type EngineLine } from '@margin/core/types';
import { useBoard } from './board';
import type { ExplainEngine } from './explain';
import type { BoardTools } from './viewOptions';

// ---------- Inspecting pieces ----------

const useInspected = create<{ at?: { fen: string; square: string } }>(() => ({}));

/** Look at the piece on a square of `fen`; the same one again, or an empty square, puts it away. */
export function inspectAt(fen: string, square: string): void {
  const { at } = useInspected.getState();
  useInspected.setState({ at: at?.fen === fen && at.square === square ? undefined : { fen, square } });
}

export interface Closer {
  inspection?: Inspection;
  highlights?: Highlights;
}

/** What the look-closer tools say about the position on the board. A picked piece comes before a highlighted theme. */
export function useCloser(fen: string, tools: Pick<BoardTools, 'inspect' | 'highlight'>, on: boolean): Closer {
  const at = useInspected((s) => s.at);
  const square = on && tools.inspect && at?.fen === fen ? at.square : undefined;
  // Coming back to a position later starts afresh.
  useEffect(() => () => useInspected.setState({ at: undefined }), [fen]);
  return useMemo(() => {
    const inspection = square ? inspectSquare(fen, square) : undefined;
    return { inspection, highlights: on && !inspection && tools.highlight !== 'none' ? highlight(fen, tools.highlight) : undefined };
  }, [fen, square, tools.highlight, on]);
}

export interface CloserShape {
  orig: string;
  dest?: string;
  brush: 'threat' | 'green' | 'yellow';
}

export function closerShapes({ inspection, highlights }: Closer): CloserShape[] {
  if (inspection) {
    return [
      { orig: inspection.square, brush: inspection.loose ? 'threat' : 'green' },
      ...inspection.attackers.map((a) => ({ orig: a.square, dest: inspection.square, brush: 'threat' as const })),
      ...inspection.defenders.map((d) => ({ orig: d.square, dest: inspection.square, brush: 'green' as const })),
    ];
  }
  if (!highlights) return [];
  const brush = { bad: 'threat', warn: 'yellow', good: 'green' } as const;
  return [...highlights.marks.map((m) => ({ orig: m.square, brush: brush[m.tone] })), ...highlights.arrows.map((a) => ({ orig: a.from, dest: a.to, brush: 'threat' as const }))];
}

/** "Attacked by Bg4, defended by Qd1 and g2". */
export function touchText(i: Inspection): string {
  const names = (ts: Inspection['attackers']) => ts.map((t) => (t.held ? `${t.name} (can’t take)` : t.name)).join(', ');
  const parts = [i.attackers.length && `attacked by ${names(i.attackers)}`, i.defenders.length && `defended by ${names(i.defenders)}`].filter(Boolean).join(', ');
  return parts && parts[0]!.toUpperCase() + parts.slice(1);
}

// ---------- Folded variations ----------

/** Variations folded or opened by hand, by their first move's id. The view's setting decides about the rest. */
export const useFolds = create<{ byHand: Record<string, boolean> }>(() => ({ byHand: {} }));

function setFold(id: string, folded: boolean): void {
  useFolds.setState((s) => ({ byHand: { ...s.byHand, [id]: folded } }));
}

/** Changing the setting starts over. */
export function resetFolds(): void {
  useFolds.setState({ byHand: {} });
}

/** Whether the variation starting at `path` is folded. It never is while a move further into it is on the board. */
export function isFolded(path: Path, current: Path, byHand: Record<string, boolean>, foldLines: boolean): boolean {
  if (current.length > path.length && same(path, current, path.length)) return false;
  return byHand[path.at(-1)!] ?? foldLines;
}

/** Fold the variation starting at `path`, or open it. The board steps back to its first move if it was further in. */
export function toggleFold(path: Path, folded: boolean): void {
  const s = useBoard.getState();
  if (folded && s.path.length > path.length && same(path, s.path, path.length)) s.goto(path);
  setFold(path.at(-1)!, folded);
}

/** The start of the variation a move belongs to, if it has more than that one move; undefined on the main line. */
export function variationOf(root: TreeNode, path: Path): Path | undefined {
  let start: Path | undefined;
  let n: TreeNode | undefined = root;
  path.forEach((id, i) => {
    if (n?.children[0]?.id !== id) start = path.slice(0, i + 1);
    n = n?.children.find((c) => c.id === id);
  });
  return start && nodeAt(root, start)?.children.length ? start : undefined;
}

/** "4 more moves", for a folded variation. */
export function foldedText(start: TreeNode): string {
  const n = countNodes(start) - 1;
  return `${n} more ${n === 1 ? 'move' : 'moves'}`;
}

// ---------- The evaluation along the line ----------

/** Evaluations worked out for the graph, by position. Also what an exported PGN gets. */
const evals = new Map<string, EngineEval>();

export function knownEval(fen: string): SavedEval | undefined {
  const line = evals.get(fenKey(fen))?.lines[0];
  if (!line) return undefined;
  return line.mateWhite !== undefined ? (line.mateWhite ? { mate: line.mateWhite } : undefined) : line.cpWhite !== undefined && Math.abs(line.cpWhite) < 50_000 ? { cp: line.cpWhite } : undefined;
}

export interface GraphPoint {
  path: Path;
  /** "4. Ng5", or "Start". */
  label: string;
  /** White's winning chances, 0–100; undefined until known. */
  win?: number;
  evalText?: string;
}

export interface LineGraph {
  points: GraphPoint[];
  /** Which point is on the board. */
  at: number;
  busy: boolean;
}

/** A few at a time, so an explanation asked for meanwhile doesn't wait for the whole line. */
const BATCH = 4;

const same = (a: Path, b: Path, n: number) => a.length >= n && b.length >= n && a.slice(0, n).every((id, i) => id === b[i]);

/**
 * The line through the current move, evaluated from end to end. Stepping back
 * along it doesn't change which line it is.
 */
export function useLineGraph(engine: ExplainEngine | undefined, on: boolean): LineGraph | undefined {
  const root = useBoard((s) => s.root);
  const path = useBoard((s) => s.path);
  const last = useRef<Path>([]);
  const [done, setDone] = useState(0);
  const line = useMemo(() => {
    const kept = same(last.current, path, path.length) && nodeAt(root, last.current) ? last.current : path;
    return (last.current = mainlinePath(root, kept));
  }, [root, path]);
  const nodes = useMemo(() => nodesOn(root, line), [root, line]);
  const key = nodes.map((n) => fenKey(n.fen)).join('|');
  const missing = on ? nodes.filter((n) => !evals.has(fenKey(n.fen))) : [];

  useEffect(() => {
    if (!on || !engine || !missing.length) return;
    const ctrl = new AbortController();
    void (async () => {
      const limits = { nodes: ENGINE_PRESETS.fast.nodes };
      for (let i = 0; i < missing.length && !ctrl.signal.aborted; i += BATCH) {
        const some = missing.slice(i, i + BATCH);
        const found = await engine.evaluate(some.map((n) => ({ fen: n.fen, fenKey: fenKey(n.fen) })), { limits, multipv: engine.budget.multipv, exact: false }, ctrl.signal);
        some.forEach((n, k) => evals.set(fenKey(n.fen), found[k]!));
        if (!ctrl.signal.aborted) setDone((x) => x + 1);
      }
    })().catch((e: Error) => {
      if (e.name !== 'AbortError') console.error('[analysis] graph:', e);
    });
    return () => ctrl.abort();
    // `key` stands for the line; results arriving must not restart the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, engine, key]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const points = useMemo(() => nodes.map((n, i) => pointOf(n, line.slice(0, i), root)), [nodes, line, root, done]);
  // Two moves make no graph.
  return on && nodes.length > 3 ? { points, at: path.length, busy: missing.length > 0 } : undefined;
}

function pointOf(n: TreeNode, path: Path, root: TreeNode): GraphPoint {
  const { n: num, white } = moveNumberOf(n, root.fen);
  const label = n.san ? `${num}${white ? '.' : '…'} ${n.san}` : 'Start';
  const line = evals.get(fenKey(n.fen))?.lines[0] ?? (n.eval && savedLine(n.eval));
  return { path, label, win: line && lineWinWhite(line), evalText: line && formatEval(line) };
}

const savedLine = (e: SavedEval): EngineLine => ({ rank: 1, pvUci: [], ...('mate' in e ? { mateWhite: e.mate } : { cpWhite: e.cp }) });
