import type { EngineEval, Ply } from '@margin/core/types';
import type { ExplainFacts } from '@margin/core/explain/facts';
import { primaryMotif } from '@margin/core/explain/phrases';
import type { BalanceLine } from '@margin/core/positional/balance';
import type { Brush, Key, Shape } from '../../board/types';

const ERROR = new Set(['inaccuracy', 'mistake', 'blunder', 'miss']);

/** An arrow for a UCI move. The board draws knight moves as L-shaped arrows itself. */
export function moveArrow(uci: string, brush: Brush = 'better'): Shape {
  return { orig: uci.slice(0, 2) as Key, dest: uci.slice(2, 4) as Key, brush };
}
const ring = (sq: string, brush: Brush): Shape => ({ orig: sq as Key, brush });
const arrow = (from: string, to: string, brush: Brush): Shape => ({ orig: from as Key, dest: to as Key, brush });

/**
 * What "Show idea" draws for a move (the desktop's ideaShapes), from the same
 * facts the bubble states: the mate line, the piece that's lost, the tactic,
 * or the everyday idea. Empty when there is nothing worth drawing.
 */
export function ideaShapes(f: ExplainFacts, ply: Pick<Ply, 'uci'>, before: EngineEval | undefined, after: EngineEval | undefined): Shape[] {
  const reply = after?.lines[0]?.pvUci ?? [];
  const best = before?.lines[0]?.pvUci ?? [];
  const line = (pv: readonly string[], n: number, brush: Brush) => pv.slice(0, n).map((u) => moveArrow(u, brush));

  const mated = f.allowsMateIn ?? f.hastensMate?.to;
  if (mated !== undefined && reply.length) return line(reply, Math.min(reply.length, mated * 2 - 1), 'threat');
  if ((f.missedMateIn !== undefined || f.fasterMateIn !== undefined) && best.length) {
    const n = f.missedMateIn ?? f.fasterMateIn ?? 1;
    return line(best, Math.min(best.length, n * 2 - 1), 'better');
  }

  if (f.loses && reply[0]) return [moveArrow(reply[0], 'threat'), ring(f.loses.square, 'threat')];

  // What the move lets happen, and the move that wouldn't have.
  if (ERROR.has(f.cls) && f.contrast?.harms.length && !f.threats.length && reply[0]) return [moveArrow(reply[0], 'threat'), ...(best[0] ? [moveArrow(best[0], 'better')] : [])];

  if (f.cls === 'miss' && best[0]) return [moveArrow(best[0], 'better')];

  const tactic = ERROR.has(f.cls) ? primaryMotif(f.threats) : primaryMotif(f.motifsPlayed);
  if (tactic?.by && tactic.targets.length) {
    const brush: Brush = ERROR.has(f.cls) ? 'threat' : 'better';
    return tactic.targets.filter((t) => t.square !== tactic.by!.square).map((t) => arrow(tactic.by!.square, t.square, brush));
  }

  const shapes: Shape[] = [];
  for (const i of f.ideas ?? []) {
    if ((i.kind === 'attacks' || i.kind === 'defends') && i.piece && i.target) shapes.push(arrow(i.piece.square, i.target.square, 'better'));
    else if (i.kind === 'blocks-centre-pawn' && i.target) shapes.push(ring(i.target.square, 'threat'));
    else if (i.kind === 'early-queen' || i.kind === 'moves-twice' || i.kind === 'king-walk') shapes.push(moveArrow(ply.uci, 'threat'));
    else if (['develops', 'castles', 'centre-pawn', 'retreats', 'passed-pawn', 'king-active'].includes(i.kind)) shapes.push(moveArrow(ply.uci, 'better'));
  }
  const seen = new Set<string>();
  return shapes.filter((s) => {
    const k = `${s.orig}${s.dest ?? ''}${s.brush}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** What a line of "Why is White better?" points at. Things that help the other side are drawn as threats. */
export function whyShapes(l: BalanceLine | undefined, me?: 'white' | 'black'): Shape[] {
  if (!l) return [];
  const brush: Brush = me && l.side !== me ? 'threat' : 'better';
  return [...l.rings.map((sq) => ring(sq, brush)), ...l.arrows.map((a) => arrow(a.from, a.to, brush))];
}
