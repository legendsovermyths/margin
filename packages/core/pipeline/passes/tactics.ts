import { capturedRole } from '../../chess/line';
import type { Color, EngineEval } from '../../types';
import type { AnalysisPass } from '../types';
import { isError } from '../../classify/classify';
import { tagMove, type Motif } from '../../tactics/motifs';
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

export const tacticsPass: AnalysisPass<TacticsOutput> = {
  id: 'tactics',
  label: 'Tactics',
  // 4: finer points name what was missed too.
  version: 4,
  requires: ['engine', 'classify'],
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const out: TacticsOutput = { played: [], missed: [], threats: [] };
    ctx.plies.forEach((p, i) => {
      const before = evals[i];
      const after = evals[i + 1];
      const opp: Color = p.color === 'w' ? 'b' : 'w';
      const afterMate = mateFor(after, p.color);
      const prevPly = ctx.plies[i - 1];
      const prevUci = prevPly?.uci;
      const prevCaptured = prevPly ? capturedRole(prevPly.fenBefore, prevPly.uci) : undefined;
      out.played.push(
        tagMove(p.fenBefore, p.uci, after?.lines[0]?.pvUci ?? [], { mateInAfter: afterMate !== undefined ? afterMate + 1 : undefined, prevUci, prevCaptured }),
      );
      const cls = moves[i]!;
      const best = before?.lines[0];
      const lesson = isError(cls.cls) || cls.group === 'finer' || cls.group === 'habit';
      if (lesson && best?.pvUci[0] && best.pvUci[0] !== p.uci) {
        out.missed.push(tagMove(p.fenBefore, best.pvUci[0], best.pvUci.slice(1), { mateInAfter: mateFor(before, p.color), prevUci, prevCaptured }));
      } else out.missed.push([]);
      const reply = after?.lines[0];
      if (isError(cls.cls) && reply?.pvUci[0]) {
        out.threats.push(tagMove(p.fenAfter, reply.pvUci[0], reply.pvUci.slice(1), { mateInAfter: mateFor(after, opp), prevUci: p.uci, prevCaptured: capturedRole(p.fenBefore, p.uci) }));
      } else out.threats.push([]);
      if (i % 8 === 0) ctx.progress(i / ctx.plies.length);
    });
    return out;
  },
};
