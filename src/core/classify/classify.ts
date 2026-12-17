import type { Color, EngineEval, MoveClass } from '@shared/types';
import { evalWinWhite, forSide, lineWinWhite } from '../maths/winprob';
import { detectSacrifice, type SacrificeResult } from './sacrifice';

/**
 * Expected-points-lost thresholds (0..1 scale) published by chess.com.
 * A move is classified by the first threshold its loss does not exceed.
 */
export const THRESHOLDS = {
  best: 0.001,
  excellent: 0.02,
  good: 0.05,
  inaccuracy: 0.1,
  mistake: 0.2,
} as const;

/** Special-class constants (win-percentage points, mover's point of view). */
export const RULES = {
  /** Great: the second-best line must be at least this much worse. */
  onlyMoveGap: 10,
  /** Great is not awarded when the best line was already this decisive. */
  decidedAbove: 97,
  decidedBelow: 3,
  /** Brilliant is not awarded when the mover was already completely winning (about +6). */
  brilliantMaxBest: 90,
  /** Missing a forced mate this short is a Miss even if the position stays winning. */
  missMateWithin: 2,
  /** Walking into a forced mate from a position this good (pawns, mover's view) or better is a Blunder;
   *  from worse than that but at least allowsMateMistakeFrom, a Mistake; otherwise an Inaccuracy. */
  allowsMateBlunderFrom: -7,
  allowsMateMistakeFrom: -10,
  /** Losing a forced mate this short (but longer than missMateWithin) is a Miss
   *  if the mover still has at least missMateStillWinning win%. Longer mates are
   *  graded by win% alone: a mate in 7 is not a fair "miss". */
  missMateLostWithin: 3,
  missMateStillWinning: 90,
  /** Brilliant: the mover must not be worse afterwards. */
  brilliantMinAfter: 50,
  /** Miss: the opponent's previous move must have handed over at least this much. */
  missMinOpportunity: 10,
  /** Miss: fraction of the opportunity that must be kept to avoid a Miss. */
  missCaptureFraction: 0.5,
  /** Miss: tolerance for ending slightly below the pre-gift level. */
  missSlack: 5,
} as const;

export interface ClassifyInput {
  color: Color;
  uci: string;
  fenBefore: string;
  legalMoveCount: number;
  inBook: boolean;
  isPromotion: boolean;
  /** Engine evaluation of the position before the move (MultiPV ≥ 2 preferred). */
  before: EngineEval;
  /** Engine evaluation of the position after the move. */
  after: EngineEval;
  /** The opponent's previous move, when there was one. */
  prev?: {
    uci: string;
    isCapture: boolean;
    /** Opponent's expected-points loss on that move (0..1). */
    loss: number;
    /** Evaluation of the position before the opponent's move. */
    before: EngineEval;
  };
  /** Optional multiplier for the loss thresholds (rating scaling); 1 = chess.com defaults. */
  thresholdScale?: number;
}

export interface Classification {
  cls: MoveClass;
  /** Expected points lost, 0..1. */
  loss: number;
  /** Mover's win% with the best move. */
  bestWin: number;
  /** Mover's win% after the move played. */
  afterWin: number;
  /** Mover's win% with the second-best move, if known. */
  secondWin?: number;
  isTopMove: boolean;
  /** Machine-readable reasons; explanations are built from these. */
  reasons: string[];
  sacrifice?: SacrificeResult;
  /** Set for Miss: the opponent's gift (win% points) and what was kept. */
  miss?: { opportunity: number; captured: number };
}

function baseClass(loss: number, scale: number): MoveClass {
  if (loss <= THRESHOLDS.best) return 'best';
  if (loss <= THRESHOLDS.excellent * scale) return 'excellent';
  if (loss <= THRESHOLDS.good * scale) return 'good';
  if (loss <= THRESHOLDS.inaccuracy * scale) return 'inaccuracy';
  if (loss <= THRESHOLDS.mistake * scale) return 'mistake';
  return 'blunder';
}

const SEVERITY: Record<MoveClass, number> = {
  brilliant: 0,
  great: 0,
  best: 0,
  book: 0,
  forced: 0,
  excellent: 1,
  good: 2,
  inaccuracy: 3,
  miss: 4,
  mistake: 4,
  blunder: 5,
};

export function isError(cls: MoveClass): boolean {
  return cls === 'inaccuracy' || cls === 'mistake' || cls === 'blunder' || cls === 'miss';
}

/**
 * Threshold multiplier for rating-aware grading: 1.0 (strict) from 2000 up,
 * rising linearly to 1.5 at 600 and below, so weaker players' small slips are
 * graded more gently. Only the Excellent…Blunder boundaries scale; Best,
 * Great, Brilliant, Miss, mates and accuracy are unaffected.
 */
export function thresholdScaleFor(rating: number | undefined): number {
  if (!rating) return 1;
  if (rating >= 2000) return 1;
  if (rating <= 600) return 1.5;
  return 1 + (0.5 * (2000 - rating)) / 1400;
}

/** Mate distance for the mover in a line (positive = mover mates), or undefined. */
function moverMate(ev: EngineEval, color: Color): number | undefined {
  const m = ev.lines[0]?.mateWhite;
  if (m === undefined) return undefined;
  return color === 'w' ? m : -m;
}

export function classifyMove(input: ClassifyInput): Classification {
  const { color, before, after } = input;
  const scale = input.thresholdScale ?? 1;
  const best = before.lines[0];
  const second = before.lines[1];
  const bestWin = best ? forSide(lineWinWhite(best), color) : 50;
  const secondWin = second ? forSide(lineWinWhite(second), color) : undefined;
  const afterWin = forSide(evalWinWhite(after), color);
  const loss = Math.max(0, bestWin - afterWin) / 100;
  const isTopMove = best?.pvUci[0] === input.uci;
  const reasons: string[] = [];
  const result = (cls: MoveClass, extra: Partial<Classification> = {}): Classification => ({
    cls,
    loss,
    bestWin,
    afterWin,
    secondWin,
    isTopMove,
    reasons,
    ...extra,
  });

  if (input.legalMoveCount === 1) {
    reasons.push('FORCED');
    return result('forced');
  }
  if (input.inBook) {
    reasons.push('BOOK');
    return result('book');
  }
  // Delivering checkmate is always the best move.
  if (after.terminal === 'checkmate') {
    reasons.push('CHECKMATE');
    return result('best');
  }

  let cls = baseClass(loss, scale);
  if (isTopMove) cls = 'best';

  // Forced mates. Mate counts are the mating side's moves, so the fastest
  // continuation after a mate-in-N move leaves a mate in N−1.
  const mateBefore = moverMate(before, color);
  const mateAfterOpp = after.lines[0]?.mateWhite;
  const mateAfter = mateAfterOpp === undefined ? undefined : color === 'w' ? mateAfterOpp : -mateAfterOpp;
  if (!isTopMove && mateBefore !== undefined && mateBefore > 0) {
    const keepsMate = mateAfter !== undefined && mateAfter > 0;
    const fastest = keepsMate && mateAfter! <= mateBefore - 1;
    if (!fastest) {
      reasons.push(keepsMate ? `SLOWER_MATE ${mateBefore}->${mateAfter}` : `MISSED_MATE ${mateBefore}`);
      if (mateBefore <= RULES.missMateWithin) {
        // Missing a mate in one or two is the lesson of the move, whatever else happens.
        if (SEVERITY[cls] < SEVERITY.miss || afterWin >= RULES.brilliantMinAfter) cls = 'miss';
      } else if (keepsMate) {
        if (SEVERITY[cls] < SEVERITY.excellent) cls = 'excellent';
      } else if (mateBefore <= RULES.missMateLostWithin && afterWin >= RULES.missMateStillWinning) {
        cls = 'miss';
      }
    }
  }
  if (mateAfter !== undefined && mateAfter < 0 && !(mateBefore !== undefined && mateBefore < 0)) {
    reasons.push('ALLOWS_MATE');
    // Walking into mate is never a small slip, even when win% barely moves.
    const bestPawns = best?.mateWhite !== undefined ? (moverMate(before, color)! > 0 ? 100 : -100) : ((best?.cpWhite ?? 0) * (color === 'w' ? 1 : -1)) / 100;
    const floor: MoveClass =
      bestPawns >= RULES.allowsMateBlunderFrom ? 'blunder' : bestPawns >= RULES.allowsMateMistakeFrom ? 'mistake' : 'inaccuracy';
    if (SEVERITY[cls] < SEVERITY[floor]) cls = floor;
  }
  if (cls === 'miss') return result('miss', {});

  // ---- Brilliant ----
  let sacrifice: SacrificeResult | undefined;
  const decided = bestWin >= RULES.decidedAbove || bestWin <= RULES.decidedBelow;
  if (
    loss <= THRESHOLDS.excellent &&
    !input.isPromotion &&
    bestWin < RULES.brilliantMaxBest &&
    bestWin > RULES.decidedBelow &&
    afterWin >= RULES.brilliantMinAfter
  ) {
    sacrifice = detectSacrifice(input.fenBefore, input.uci, after.lines[0]?.pvUci ?? []);
    if (sacrifice.isSacrifice) {
      reasons.push(`SACRIFICE net=${sacrifice.settledNet} offered=${sacrifice.offered}`);
      return result('brilliant', { sacrifice });
    }
  }

  // ---- Great ----
  if (isTopMove && loss <= THRESHOLDS.excellent && !decided && secondWin !== undefined) {
    const gap = bestWin - secondWin;
    const prev = input.prev;
    // Taking back, or taking the piece that just arrived, is obvious rather than "great".
    const isRecapture = !!prev && prev.uci.slice(2, 4) === input.uci.slice(2, 4);
    if (gap >= RULES.onlyMoveGap && !isRecapture) {
      reasons.push(`ONLY_MOVE gap=${gap.toFixed(1)}`);
      return result('great', { sacrifice });
    }
  }

  // ---- Miss ----
  const prev = input.prev;
  // A move that throws the game away stays a Blunder even after an opponent's error.
  const missable = cls === 'inaccuracy' || cls === 'mistake' || (cls === 'blunder' && afterWin >= RULES.brilliantMinAfter);
  if (prev && missable && prev.loss >= THRESHOLDS.inaccuracy) {
    const winBeforeGift = forSide(evalWinWhite(prev.before), color);
    const opportunity = bestWin - winBeforeGift;
    const captured = afterWin - winBeforeGift;
    if (
      opportunity >= RULES.missMinOpportunity &&
      captured < RULES.missCaptureFraction * opportunity &&
      loss > THRESHOLDS.good &&
      afterWin >= winBeforeGift - RULES.missSlack
    ) {
      reasons.push(`MISS opportunity=${opportunity.toFixed(1)} captured=${captured.toFixed(1)}`);
      return result('miss', { sacrifice, miss: { opportunity, captured } });
    }
  }

  return result(cls, { sacrifice });
}
