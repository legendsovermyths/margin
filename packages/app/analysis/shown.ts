import { useMemo } from 'react';
import { moveNumberOf, nodeAt, nodesOn, type Path } from '@margin/core/analysis/tree';
import { lineMoves, type VariationMove } from '@margin/core/analysis/variation';
import type { MoveExplanation } from '@margin/core/explain/explainMove';
import { keepPreview, useBoard, useCompare, usePreview, type CompareSet, type PreviewLine } from './board';
import type { Subject } from './explain';

export interface LineStart {
  base: Path;
  prefix: string[];
}

/** What the board shows and what Understand is about, from the tree, the preview and the comparison. */
export interface Shown {
  preview?: PreviewLine;
  /** The previewed move on the board. */
  move?: VariationMove;
  /** The position on the board. */
  fen: string;
  /** The position Understand is about: a line only pointed at doesn't count. */
  subjectFen: string;
  subject?: Subject;
  /** "4. O-O"; undefined where no move has been played. */
  title?: string;
  /** Where lines from this position start, and lines that replace the move. */
  from: LineStart;
  before: LineStart;
  /** The comparison to show: the board is at its position, one of its moves, or a line from there. */
  comparing?: CompareSet;
  /** The move from the compared position that is on the board, or whose line is. */
  comparedMove?: string;
}

/** "4. O-O" or "4… Nf6", from the position before the move. */
export function numbered(fenBefore: string, san: string): string {
  const [, turn, , , , full] = fenBefore.split(' ');
  return `${full}${turn === 'w' ? '.' : '…'} ${san}`;
}

export function useShown(understand: boolean): Shown {
  const root = useBoard((s) => s.root);
  const path = useBoard((s) => s.path);
  const pinned = usePreview((s) => s.pinned);
  const hover = usePreview((s) => s.hover);
  const compare = useCompare((s) => s.set);

  return useMemo(() => {
    const movesOf = (p: PreviewLine | undefined) => {
      const from = p && nodeAt(root, p.base);
      return from ? lineMoves(from.fen, p.ucis.slice(0, p.at)) : [];
    };
    const preview = hover ?? pinned;
    const node = nodeAt(root, path) ?? root;
    const pinnedMoves = movesOf(pinned);
    const move = (hover ? movesOf(hover) : pinnedMoves).at(-1);
    const subjectFen = pinnedMoves.at(-1)?.fen ?? node.fen;

    const nodes = nodesOn(root, pinned?.base ?? path);
    const moves = [...nodes.slice(1).map((n, i) => ({ fenBefore: nodes[i]!.fen, uci: n.uci!, san: n.san! })), ...pinnedMoves];
    const last = moves.at(-1);
    const subject = last && { fen: last.fenBefore, uci: last.uci, earlier: moves.slice(0, -1).map(({ fenBefore, uci, san }) => ({ fenBefore, uci, san })) };

    let title: string | undefined;
    if (pinnedMoves.length) title = numbered(pinnedMoves.at(-1)!.fenBefore, pinnedMoves.at(-1)!.san);
    else if (node.san) {
      const { n, white } = moveNumberOf(node, root.fen);
      title = `${n}${white ? '.' : '…'} ${node.san}`;
    }
    const prefix = pinned ? pinned.ucis.slice(0, pinned.at) : [];
    const comparing = understand ? comparingAt(compare) : undefined;
    return {
      preview,
      move,
      fen: move?.fen ?? node.fen,
      subjectFen,
      subject,
      title,
      from: { base: pinned?.base ?? path, prefix },
      before: pinned ? { base: pinned.base, prefix: prefix.slice(0, -1) } : { base: path.slice(0, -1), prefix: [] },
      comparing,
      comparedMove: comparing && (subject?.fen === comparing.fen ? subject.uci : pinned?.ucis.slice(0, pinned.at)[comparing.prefix.length]),
    };

    function comparingAt(set: CompareSet | undefined): CompareSet | undefined {
      const from = set && nodeAt(root, set.base);
      if (!set || !from) return undefined;
      const position = set.prefix.length ? lineMoves(from.fen, set.prefix).at(-1)?.fen : from.fen;
      if (position !== set.fen) return undefined;
      const base = set.base.join('/');
      if (pinned) return pinned.base.join('/') === base && set.prefix.every((u, i) => pinned.ucis[i] === u) && pinned.at >= set.prefix.length ? set : undefined;
      return path.join('/') === base || (!set.prefix.length && path.slice(0, -1).join('/') === base) ? set : undefined;
    }
  }, [root, path, pinned, hover, compare, understand]);
}

/** Play a move where the board is: a previewed line is kept, and at the compared position the move joins the comparison. */
export function playHere(uci: string, shown: Shown): void {
  keepPreview();
  if (!useBoard.getState().play(uci)) return;
  const { root, path } = useBoard.getState();
  const played = nodeAt(root, path)?.uci;
  if (shown.comparing && shown.fen === shown.comparing.fen && played) useCompare.getState().add(played);
}

/** Put a move next to the engine's choice, or next to the runner-up if it is the engine's choice. */
export function startCompare(move: MoveExplanation, shown: Shown): void {
  if (!shown.subject) return;
  const other = move.before.lines.map((l) => l.pvUci[0]).find((u) => u && u !== move.uci);
  useCompare.getState().start({ ...shown.before, fen: move.fen, earlier: shown.subject.earlier, moves: [move.uci, ...(other ? [other] : [])] });
}

/** Put the compared position on the board, to add another move from it. */
export function showCompared(set: CompareSet): void {
  useBoard.getState().goto(set.base);
  usePreview.getState().clear();
  if (set.prefix.length) usePreview.getState().pin({ base: set.base, ucis: set.prefix, at: set.prefix.length });
}

/** A compared move with the engine's line after it, from where the comparison starts. */
export function comparedLine(set: CompareSet, uci: string, result: MoveExplanation | undefined): string[] {
  return [...set.prefix, uci, ...(result?.after.lines[0]?.pvUci ?? []).slice(0, 13)];
}

/** Plies of each compared line that "Keep lines" adds. */
const KEEP_PLIES = 6;

export function keepCompared(set: CompareSet, results: Record<string, MoveExplanation>): void {
  useBoard.getState().addLines(set.base, set.moves.map((m) => comparedLine(set, m, results[m]).slice(0, set.prefix.length + KEEP_PLIES)));
}
