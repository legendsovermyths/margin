import { capturedRole } from '../../chess/line';
import type { Color, EngineEval, MoveClass } from '../../types';
import type { AnalysisPass } from '../types';
import { isError } from '../../classify/classify';
import type { LevelGroup } from '../../level/level';
import { setUp, tagMove, type Motif } from '../../tactics/motifs';
import type { ClassifyOutput } from './classify';
import type { EngineOutput } from './engine';

export interface TacticsOutput {
  /** Motifs of the move actually played. */
  played: Motif[][];
  /** Motifs of the engine's best move, for plies where the played move was an error. */
  missed: Motif[][];
  /** Motifs of the opponent's best reply after an error (what the move allowed). */
  threats: Motif[][];
}

/** Mate distance for `side` in an evaluation's best line, or undefined. */
function mateFor(ev: EngineEval | undefined, side: Color): number | undefined {
  const m = ev?.lines[0]?.mateWhite;
  if (m === undefined) return undefined;
  const v = side === 'w' ? m : -m;
  return v > 0 ? v : undefined;
}

export interface MoveMotifs {
  played: Motif[];
  missed: Motif[];
  threats: Motif[];
}

/** The tactics of one move: what it plays, and on an error or a finer point what it missed, and on an error what it allowed. */
export function moveMotifs(m: {
  color: Color;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  cls: MoveClass;
  group?: LevelGroup;
  before?: EngineEval;
  after?: EngineEval;
  prev?: { fenBefore: string; uci: string };
}): MoveMotifs {
  const { before, after } = m;
  const opp: Color = m.color === 'w' ? 'b' : 'w';
  const afterMate = mateFor(after, m.color);
  const prevUci = m.prev?.uci;
  const prevCaptured = m.prev ? capturedRole(m.prev.fenBefore, m.prev.uci) : undefined;
  const out: MoveMotifs = {
    played: tagMove(m.fenBefore, m.uci, after?.lines[0]?.pvUci ?? [], { mateInAfter: afterMate !== undefined ? afterMate + 1 : undefined, prevUci, prevCaptured }),
    missed: [],
    threats: [],
  };
  const best = before?.lines[0];
  if ((isError(m.cls) || m.group === 'finer' || m.group === 'habit') && best?.pvUci[0] && best.pvUci[0] !== m.uci) {
    out.missed = tagMove(m.fenBefore, best.pvUci[0], best.pvUci.slice(1), { mateInAfter: mateFor(before, m.color), prevUci, prevCaptured });
    // The best move may only be the way to the tactic.
    const later = out.missed.length ? undefined : setUp(m.fenBefore, best.pvUci);
    if (later) out.missed.push(later);
  }
  const reply = after?.lines[0];
  if (isError(m.cls) && reply?.pvUci[0]) {
    out.threats = tagMove(m.fenAfter, reply.pvUci[0], reply.pvUci.slice(1), { mateInAfter: mateFor(after, opp), prevUci: m.uci, prevCaptured: capturedRole(m.fenBefore, m.uci) });
    const later = out.threats.length ? undefined : setUp(m.fenAfter, reply.pvUci);
    if (later) out.threats.push(later);
  }
  return out;
}

export const tacticsPass: AnalysisPass<TacticsOutput> = {
  id: 'tactics',
  label: 'Tactics',
  // 4: finer points name what was missed too. 5: a pinned piece can't take. 6: tactics over two moves, and ones a move sets up.
  version: 6,
  requires: ['engine', 'classify'],
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const out: TacticsOutput = { played: [], missed: [], threats: [] };
    ctx.plies.forEach((p, i) => {
      const c = moves[i]!;
      const m = moveMotifs({ color: p.color, uci: p.uci, fenBefore: p.fenBefore, fenAfter: p.fenAfter, cls: c.cls, group: c.group, before: evals[i], after: evals[i + 1], prev: ctx.plies[i - 1] });
      out.played.push(m.played);
      out.missed.push(m.missed);
      out.threats.push(m.threats);
      if (i % 8 === 0) ctx.progress(i / ctx.plies.length);
    });
    return out;
  },
};
