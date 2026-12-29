import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import type { EngineEval, Ply } from '@margin/core/types';
import type { ExplainFacts } from '@margin/core/explain/facts';
import { primaryMotif } from '@margin/core/explain/phrases';
import { moveArrow } from '../../lib/arrows';

const ERROR = new Set(['inaccuracy', 'mistake', 'blunder', 'miss']);
const ring = (sq: string, brush: string): DrawShape => ({ orig: sq as Key, brush });
const arrow = (from: string, to: string, brush: string, o: 'white' | 'black'): DrawShape => moveArrow(`${from}${to}`, o, brush);

/**
 * What "Show idea" draws for a move, from the same facts the bubble states:
 * the mate line, the piece that's lost, the tactic, or the everyday idea.
 * Empty when there is nothing worth drawing.
 */
export function ideaShapes(f: ExplainFacts, ply: Pick<Ply, 'uci'>, before: EngineEval | undefined, after: EngineEval | undefined, o: 'white' | 'black'): DrawShape[] {
  const reply = after?.lines[0]?.pvUci ?? [];
  const best = before?.lines[0]?.pvUci ?? [];
  const line = (pv: readonly string[], n: number, brush: string) => pv.slice(0, n).map((u) => moveArrow(u, o, brush));

  // Mates: the line that mates, for whichever side it is.
  const mated = f.allowsMateIn ?? f.hastensMate?.to;
  if (mated !== undefined && reply.length) return line(reply, Math.min(reply.length, mated * 2 - 1), 'threat');
  if ((f.missedMateIn !== undefined || f.fasterMateIn !== undefined) && best.length) {
    const n = f.missedMateIn ?? f.fasterMateIn ?? 1;
    return line(best, Math.min(best.length, n * 2 - 1), 'best');
  }

  // A piece that's lost, and the move that takes it.
  if (f.loses && reply[0]) return [moveArrow(reply[0], o, 'threat'), ring(f.loses.square, 'threat')];

  // What the move lets happen, and the move that wouldn't have.
  if (ERROR.has(f.cls) && f.contrast?.harms.length && !f.threats.length && reply[0]) return [moveArrow(reply[0], o, 'threat'), ...(best[0] ? [moveArrow(best[0], o, 'best')] : [])];

  // A missed chance: the move that would have taken it.
  if (f.cls === 'miss' && best[0]) return [moveArrow(best[0], o, 'best')];

  // Tactics: allowed on errors, played otherwise.
  const tactic = ERROR.has(f.cls) ? primaryMotif(f.threats) : primaryMotif(f.motifsPlayed);
  if (tactic?.by && tactic.targets.length) {
    const brush = ERROR.has(f.cls) ? 'threat' : 'best';
    return tactic.targets.filter((t) => t.square !== tactic.by!.square).map((t) => arrow(tactic.by!.square, t.square, brush, o));
  }

  // Everyday ideas.
  const shapes: DrawShape[] = [];
  for (const i of f.ideas ?? []) {
    if ((i.kind === 'attacks' || i.kind === 'defends') && i.piece && i.target) shapes.push(arrow(i.piece.square, i.target.square, 'best', o));
    else if (i.kind === 'blocks-centre-pawn' && i.target) shapes.push(ring(i.target.square, 'threat'));
    else if (i.kind === 'early-queen' || i.kind === 'moves-twice' || i.kind === 'king-walk') shapes.push(moveArrow(ply.uci, o, 'threat'));
    else if (['develops', 'castles', 'centre-pawn', 'retreats', 'passed-pawn', 'king-active'].includes(i.kind)) shapes.push(moveArrow(ply.uci, o, 'best'));
  }
  // One arrow per move is enough.
  const seen = new Set<string>();
  return shapes.filter((s) => {
    const k = `${s.orig}${s.dest ?? ''}${s.brush}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
