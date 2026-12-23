import { lineMaterial } from '../../chess/line';
import { evalPosition } from '../../engine/requests';
import { fenOf, pvPositions, tryPositionFromFen } from '../../chess/position';
import type { EngineEval } from '../../types';
import type { AnalysisPass } from '../types';
import type { ClassifyOutput } from './classify';
import type { EngineOutput } from './engine';

export interface ThreatProbe {
  /** The position after the engine's reply, with the turn handed back to the replying side. */
  fen: string;
  /** What that side would do with a free move: its threat. */
  eval: EngineEval;
}

export interface ThreatCheckOutput {
  /** Per ply; null where no check was needed or possible. */
  probes: (ThreatProbe | null)[];
}

/** The same position with the other side to move ("pass"), or undefined when that isn't legal. */
export function passTurn(fen: string): string | undefined {
  const pos = tryPositionFromFen(fen);
  if (!pos || pos.isCheck()) return undefined;
  const f = fen.split(' ');
  if (f.length < 4) return undefined;
  f[1] = f[1] === 'w' ? 'b' : 'w';
  f[3] = '-';
  const out = f.join(' ');
  return tryPositionFromFen(out) ? out : undefined;
}

/** Plies whose explanation needs to know what the opponent threatens. */
const PROBED = new Set(['mistake', 'blunder']);
const LINE_PLIES = 8;
/** What the opponent would do with a free move is rarely subtle. */
const THREAT_NODES = 1_000_000;

/**
 * Probe the position after the engine's reply to a mistake or blunder: if the
 * player passed instead of answering, what would the opponent do? That move
 * is the threat ("Bf3 threatens Rh5 and mate"). Only run where the material
 * the move loses doesn't already explain it, and never when the player is in
 * check (no pass is possible) or already mated.
 */
export function threatProbePositions(
  plies: readonly { fenBefore: string; fenAfter: string; uci: string }[],
  evals: readonly EngineEval[],
  classes: readonly { cls: string }[],
): Map<number, string> {
  const out = new Map<number, string>();
  plies.forEach((p, i) => {
    if (!PROBED.has(classes[i]?.cls ?? '')) return;
    const before = evals[i]?.lines[0];
    const after = evals[i + 1]?.lines[0];
    if (!after?.pvUci[0] || after.mateWhite !== undefined) return;
    const played = lineMaterial(p.fenBefore, [p.uci, ...after.pvUci], LINE_PLIES).net;
    const best = before?.pvUci.length ? lineMaterial(p.fenBefore, before.pvUci, LINE_PLIES).net : played;
    // Two points or more of material explain the error on their own; a pawn may not.
    if (best - played >= 2) return;
    const afterReply = pvPositions(p.fenAfter, after.pvUci, 1)[1];
    const fen = afterReply && passTurn(fenOf(afterReply));
    if (fen) out.set(i, fen);
  });
  return out;
}

export const threatCheckPass: AnalysisPass<ThreatCheckOutput> = {
  id: 'threatcheck',
  label: 'Threats',
  // 2: searched with its own budget, whatever the depth setting.
  version: 2,
  requires: ['engine', 'classify'],
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const wanted = threatProbePositions(ctx.plies, evals, moves);
    const probes: (ThreatProbe | null)[] = ctx.plies.map(() => null);
    if (!wanted.size) return { probes };
    const entries = [...wanted.entries()];
    let done = 0;
    const results = await ctx.services.evaluate(
      entries.map(([, fen]) => evalPosition(fen)),
      () => ctx.progress(++done / entries.length),
      ctx.signal,
      { extra: true, limits: { nodes: THREAT_NODES } },
    );
    entries.forEach(([ply, fen], k) => {
      if (results[k]) probes[ply] = { fen, eval: results[k]! };
    });
    return { probes };
  },
};
