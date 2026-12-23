import { isError } from '../../classify/classify';
import { duelPosition, gamePositions, type EvalPosition } from '../../engine/requests';
import type { AnalysisPass } from '../types';
import type { ClassifyOutput } from './classify';
import type { EngineOutput } from './engine';
import type { TacticsOutput } from './tactics';

export interface VerifyOutput {
  /** Per ply: a separate search of the better move, as a line from the position before (UCI, the move first). */
  best: (string[] | null)[];
  /** Per ply: a separate search of the reply, as a line from the position after (UCI, the reply first). */
  reply: (string[] | null)[];
}

/** Enough to see material won back within a few moves; the lines only have to agree. */
const VERIFY_NODES = 1_000_000;

/**
 * Searches made only to check what an explanation is about to say. "Rg8 wins
 * the queen" must also be true when the engine looks at Rg8 on its own.
 */
export const verifyPass: AnalysisPass<VerifyOutput> = {
  id: 'verify',
  label: 'Checking explanations',
  // 2: also the reply to a finer point.
  version: 2,
  requires: ['engine', 'classify', 'tactics'],
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const { played } = ctx.get<TacticsOutput>('tactics');
    const positions = gamePositions(ctx.game.initialFen, ctx.plies, ctx.game.result);
    const out: VerifyOutput = { best: ctx.plies.map(() => null), reply: ctx.plies.map(() => null) };
    const wanted: { ply: number; into: 'best' | 'reply'; move: string; position: EvalPosition }[] = [];
    ctx.plies.forEach((p, ply) => {
      const m = moves[ply]!;
      if (m.cls === 'book' || m.cls === 'forced') return;
      const error = isError(m.cls);
      const best = evals[ply]!.lines[0];
      const reply = evals[ply + 1]!.lines[0];
      const ask = (into: 'best' | 'reply', at: number, move: string) => wanted.push({ ply, into, move, position: duelPosition(positions[at]!, move) });
      if (best?.pvUci[0] && best.pvUci[0] !== p.uci && best.mateWhite === undefined && (error || m.group === 'finer' || m.group === 'habit')) ask('best', ply, best.pvUci[0]);
      if (reply?.pvUci[0] && reply.mateWhite === undefined && (error || m.group === 'finer' || played[ply]!.some((t) => t.gain !== undefined))) ask('reply', ply + 1, reply.pvUci[0]);
    });
    if (!wanted.length) return out;
    let done = 0;
    const results = await ctx.services.evaluate(
      wanted.map((w) => w.position),
      () => ctx.progress(++done / wanted.length, `${done} / ${wanted.length}`),
      ctx.signal,
      { extra: true, limits: { nodes: VERIFY_NODES } },
    );
    wanted.forEach((w, k) => {
      const line = results[k]?.lines[0]?.pvUci;
      if (line?.[0] === w.move) out[w.into][w.ply] = line;
    });
    return out;
  },
};
