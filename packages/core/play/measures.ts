import { LOST, rangeOf, WON, type PlayFacts } from './play';
import type { GameSummary } from '../pipeline/passes/summary';
import type { Color, GameResult, TimeClass } from '../types';

/**
 * One game in numbers that can be averaged and compared with other players.
 * A measure is undefined when the game had no occasion for it: only a game
 * with a winning position says anything about finishing.
 */
export const MEASURES = ['finish', 'save', 'fightback', 'pace', 'forward', 'checks', 'castleEarly', 'keepPieces', 'opening', 'middlegame', 'endgame', 'resignEarly'] as const;
export type MeasureId = (typeof MEASURES)[number];

export interface Measured {
  myColor: Color;
  result: GameResult;
  termination?: string;
  timeClass: TimeClass;
  play: PlayFacts;
  /** The clock a side has for a 40-move game. */
  baseMs?: number;
  accuracyByPhase: GameSummary['accuracyByPhase'];
}

/** Moves a side must have played before its habits show in one game. */
const MIN_MOVES = 15;

export function measuresOf(g: Measured): Partial<Record<MeasureId, number>> {
  const me = g.myColor;
  const p = g.play[me];
  const { high, low, final } = rangeOf(g.play, me);
  const won = g.result === (me === 'w' ? '1-0' : '0-1');
  const lost = g.result === (me === 'w' ? '0-1' : '1-0');
  const out: Partial<Record<MeasureId, number>> = {};
  if (g.result !== '*') {
    if (high >= WON) out.finish = won ? 1 : 0;
    if (low <= LOST) out.save = lost ? 0 : 1;
    if (lost && /resign/i.test(g.termination ?? '')) out.resignEarly = final >= 30 ? 1 : 0;
  }
  if (p.back !== undefined) out.fightback = p.back ? 1 : 0;
  if (p.moves >= MIN_MOVES) {
    if (p.avgMs !== undefined && g.baseMs) out.pace = (1000 * p.avgMs) / g.baseMs;
    out.forward = (100 * p.forward) / p.moves;
    out.checks = (100 * p.checks) / p.moves;
    out.castleEarly = p.castled && p.castled <= 10 ? 1 : 0;
  }
  if (g.play.piecesAt20 !== undefined) out.keepPieces = g.play.piecesAt20;
  for (const ph of ['opening', 'middlegame', 'endgame'] as const) {
    const a = g.accuracyByPhase[ph]?.[me];
    if (a !== undefined) out[ph] = a;
  }
  return out;
}
