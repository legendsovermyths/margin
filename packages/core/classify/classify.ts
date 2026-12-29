import { lineMaterial } from '../chess/line';
import { outcomeRank } from '../chess/outcome';
import type { Color, EngineEval, EngineLine, MoveClass, TablebaseCategory } from '../types';
import { DECIDED_CP, LICHESS_CURVE, evalWinWhite, forSide, lineWinWhite, type WinCurve } from '../maths/winprob';
import { agree, duelAfter, matedAnyway } from './agreement';
import type { LevelGroup, Peers } from '../level/level';
import { materialSwing, type MaterialSwing } from './material';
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
  /** Missing a mate this short is a Miss even if a slower mate remains: it's there to be seen. */
  missMateAlways: 1,
  /** Losing a forced mate this short is a Miss even if the position stays winning. */
  missMateWithin: 2,
  /** Walking into a forced mate from a position this good (pawns, mover's view) or better is a Blunder;
   *  from worse than that but at least allowsMateMistakeFrom, a Mistake; otherwise an Inaccuracy. */
  allowsMateBlunderFrom: -7,
  allowsMateMistakeFrom: -10,
  /** Already getting mated: a move that leaves a mate this short, at least hastensMateBy moves sooner than it had
   *  to come, is at most Good. Longer mates are compared too loosely by the engine to say so. */
  hastensMateWithin: 3,
  hastensMateBy: 2,
  /** … and a Mistake when it is a mate in one, or a mate in two this much sooner. */
  hastensMateInTwoBy: 3,
  /** Losing a forced mate this short (but longer than missMateWithin) is a Miss
   *  if the mover still has at least missMateStillWinning win%. Longer mates are
   *  graded by win% alone: a mate in 7 is not a fair "miss". */
  missMateLostWithin: 3,
  missMateStillWinning: 90,
  /** Brilliant: the mover must not be worse afterwards. */
  brilliantMinAfter: 50,
  /** Miss: what was passed up is a winning position (this win% or better), a mate, or this many points of material. */
  missWinning: 70,
  missMaterial: 2,
  /** Miss: the opponent's previous move must have handed over at least this much. */
  missMinOpportunity: 10,
  /** Miss: fraction of the opportunity that must be kept to avoid a Miss. */
  missCaptureFraction: 0.5,
  /** Miss: tolerance for ending slightly below the pre-gift level. */
  missSlack: 5,
  /** Giving away at least this much material (points, and more than the best line does), for at least
   *  this many pawns of evaluation, is a Mistake whatever the win% says. */
  materialMistakeGap: 2,
  materialMistakeDrop: 2,
  /**
   * What a move costs is said at every rating. The rating softens grades (its curve is flatter, and few may find
   * the better move), but not below an Inaccuracy when the move loses this many win% points on the Lichess curve
   * in one search and `costlyBoth` in the other, nor below a Mistake from `dearFrom` and `dearBoth`.
   */
  costlyFrom: 8,
  costlyBoth: 5,
  dearFrom: 15,
  dearBoth: 12,
  /** The same for a Blunder: a rook or the queen. */
  materialBlunderGap: 5,
  materialBlunderDrop: 3,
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
  /** Exact results before and after the move, from the mover's point of view, when the tablebase knows both. */
  tablebase?: { before: TablebaseCategory; after: TablebaseCategory };
  /** The best move and this one searched against each other, when the grade was in doubt (agreement.ts). */
  duel?: EngineEval | null;
  /** Win% curve used to grade this mover (rating-aware grading); the Lichess curve by default. */
  curve?: WinCurve;
}

export interface Classification {
  cls: MoveClass;
  /** Expected points lost on the Lichess curve, 0..1. */
  loss: number;
  /** Expected points lost on the mover's grading curve, 0..1; the class thresholds apply to this. */
  gradeLoss: number;
  /** Mover's win% with the best move. */
  bestWin: number;
  /** Mover's win% after the move played. */
  afterWin: number;
  /** Mover's win% with the second-best move, if known. */
  secondWin?: number;
  isTopMove: boolean;
  /** Expected points lost on the Lichess curve in the second search, when one was made. */
  secondLoss?: number;
  /** Machine-readable reasons; explanations are built from these. */
  reasons: string[];
  sacrifice?: SacrificeResult;
  /** Two separate searches disagreed about whether this was an error, so it isn't called one. */
  closeCall?: true;
  /** The move allows a forced mate, but so does every other move. */
  matedAnyway?: true;
  /** The mover was getting mated in `from` and now is in `to`: the mate comes sooner than it had to. */
  hastensMate?: { from: number; to: number };
  /** Set for Miss: the opponent's gift (win% points) and what was kept. */
  miss?: { opportunity: number; captured: number };
  /** What players of the same level do here, and what this move therefore means for this player (core/level). */
  peers?: Peers;
  group?: LevelGroup;
  /** The grade before the player's level was taken into account, when that changed an error into a finer point. */
  was?: MoveClass;
  /** Material given away compared with the best line, when the engine lines show it. */
  material?: MaterialSwing;
}

/** The mildest grade a move's cost allows, or undefined when it cost little or the searches differ. */
export function costFloor(c: Pick<Classification, 'loss' | 'secondLoss' | 'isTopMove' | 'reasons' | 'matedAnyway'>): 'inaccuracy' | 'mistake' | undefined {
  if (c.isTopMove || c.matedAnyway || c.reasons.some((r) => r.startsWith('TB_KEEPS'))) return undefined;
  const [least, most] = [Math.min(c.loss, c.secondLoss ?? c.loss) * 100, Math.max(c.loss, c.secondLoss ?? c.loss) * 100];
  if (most >= RULES.dearFrom && least >= RULES.dearBoth) return 'mistake';
  return most >= RULES.costlyFrom && least >= RULES.costlyBoth ? 'inaccuracy' : undefined;
}

/** Never call a costly move good, whatever the player's rating. */
export function atLeastItsCost(c: Classification): Classification {
  const floor = c.cls === 'book' || c.cls === 'forced' ? undefined : costFloor(c);
  if (!floor || SEVERITY[c.cls] >= SEVERITY[floor]) return c;
  return { ...c, cls: floor, closeCall: undefined, reasons: [...c.reasons, `COSTLY ${c.cls}`] };
}

function baseClass(loss: number): MoveClass {
  if (loss <= THRESHOLDS.best) return 'best';
  if (loss <= THRESHOLDS.excellent) return 'excellent';
  if (loss <= THRESHOLDS.good) return 'good';
  if (loss <= THRESHOLDS.inaccuracy) return 'inaccuracy';
  if (loss <= THRESHOLDS.mistake) return 'mistake';
  return 'blunder';
}

export const SEVERITY: Record<MoveClass, number> = {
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

/** Centipawns for the mover in a line, or undefined for a mate or a finished game. */
function moverCp(line: EngineLine | undefined, color: Color): number | undefined {
  if (!line || line.mateWhite !== undefined || line.cpWhite === undefined || Math.abs(line.cpWhite) >= DECIDED_CP) return undefined;
  return color === 'w' ? line.cpWhite : -line.cpWhite;
}

/** Mate distance for the mover in a line (positive = mover mates), or undefined. */
function moverMate(ev: EngineEval, color: Color): number | undefined {
  const m = ev.lines[0]?.mateWhite;
  if (m === undefined) return undefined;
  return color === 'w' ? m : -m;
}

/**
 * Where the tablebase knows the result it decides: a move that keeps the
 * result is not an error, and one that throws it away is at least a Mistake.
 * Missing a mate in one stays a Miss.
 */
function settleByTablebase(c: Classification, tb: ClassifyInput['tablebase']): Classification {
  if (!tb || c.cls === 'forced' || c.cls === 'book') return c;
  const before = outcomeRank(tb.before);
  const after = outcomeRank(tb.after);
  if (before < 0 || after < 0) return c;
  if (after < before) {
    const cls = c.cls === 'miss' || SEVERITY[c.cls] < SEVERITY.mistake ? 'mistake' : c.cls;
    return { ...c, cls, reasons: [...c.reasons, `TB_THROWS ${tb.before}->${tb.after}`] };
  }
  if (!isError(c.cls) || c.hastensMate || c.reasons.includes('MISSED_QUICK_MATE')) return c;
  return { ...c, closeCall: undefined, cls: c.isTopMove ? 'best' : after === 0 ? 'good' : 'excellent', reasons: [...c.reasons, `TB_KEEPS ${tb.after}`] };
}

export function classifyMove(input: ClassifyInput): Classification {
  const c = gradeMove(input);
  const duel = input.duel;
  const after = duel && duelAfter(duel, input.uci, input.color);
  // A mate one search has found is a fact; the other not seeing it is no disagreement.
  const proven = c.reasons.some((r) => r.startsWith('ALLOWS_MATE') || r.startsWith('MISSED_MATE') || r.startsWith('SLOWER_MATE'));
  if (duel && isError(c.cls) && c.reasons.includes('ALLOWS_MATE') && matedAnyway(duel, input.color)) {
    // Mated whatever was played, but perhaps much sooner this way.
    const sooner = after && gradeMove({ ...input, before: duel, after });
    if (sooner?.hastensMate && isError(sooner.cls)) {
      return settleByTablebase({ ...c, cls: sooner.cls, hastensMate: sooner.hastensMate, reasons: [...c.reasons, ...sooner.reasons] }, input.tablebase);
    }
    return settleByTablebase({ ...c, cls: 'good', matedAnyway: true, reasons: [...c.reasons, 'MATED_ANYWAY'] }, input.tablebase);
  }
  if (duel && after && c.hastensMate) {
    const second = gradeMove({ ...input, before: duel, after });
    if (!second.hastensMate && !second.reasons.includes('ALLOWS_MATE')) {
      return settleByTablebase({ ...c, cls: 'good', hastensMate: undefined, matedAnyway: true, reasons: [...c.reasons, 'MATED_ANYWAY'] }, input.tablebase);
    }
    return settleByTablebase(c, input.tablebase);
  }
  const second = duel && after && !proven ? gradeMove({ ...input, before: duel, after }) : undefined;
  const agreed = second ? { ...agree(c, second), secondLoss: second.loss } : c;
  return settleByTablebase(atLeastItsCost(agreed), input.tablebase);
}

function gradeMove(input: ClassifyInput): Classification {
  const { color, before, after } = input;
  const curve = input.curve ?? LICHESS_CURVE;
  const best = before.lines[0];
  const second = before.lines[1];
  const bestWin = best ? forSide(lineWinWhite(best), color) : 50;
  const secondWin = second ? forSide(lineWinWhite(second), color) : undefined;
  const afterWin = forSide(evalWinWhite(after), color);
  const loss = Math.max(0, bestWin - afterWin) / 100;
  // Mates are decisive on any curve; they keep the Lichess grading and the mate rules below.
  const mateInvolved = best?.mateWhite !== undefined || after.lines[0]?.mateWhite !== undefined;
  const gradeLoss =
    curve === LICHESS_CURVE || mateInvolved
      ? loss
      : Math.max(0, (best ? forSide(lineWinWhite(best, curve), color) : 50) - forSide(evalWinWhite(after, curve), color)) / 100;
  const isTopMove = best?.pvUci[0] === input.uci;
  const reasons: string[] = [];
  let hastensMate: Classification['hastensMate'];
  const result = (cls: MoveClass, extra: Partial<Classification> = {}): Classification => ({
    cls,
    loss,
    gradeLoss,
    bestWin,
    afterWin,
    secondWin,
    isTopMove,
    reasons,
    ...(hastensMate ? { hastensMate } : {}),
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

  let cls = baseClass(gradeLoss);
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
      if (mateBefore <= RULES.missMateAlways || (mateBefore <= RULES.missMateWithin && !keepsMate)) {
        // Missing a mate this short is the lesson of the move, whatever else happens.
        if (mateBefore <= RULES.missMateAlways) reasons.push('MISSED_QUICK_MATE');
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
    // However bad it was, a mate in one is there to be seen.
    if (SEVERITY[floor] < SEVERITY.mistake && mateAfter === -1) cls = 'mistake';
    if (SEVERITY[cls] < SEVERITY[floor]) cls = floor;
  }
  // Lost either way, but how long it holds out still matters: the opponent has to find the mate.
  const closer = mateBefore !== undefined && mateBefore < 0 && mateAfter !== undefined && mateAfter < 0 ? mateAfter - mateBefore : 0;
  if (!isTopMove && closer >= RULES.hastensMateBy && mateAfter! >= -RULES.hastensMateWithin) {
    hastensMate = { from: -mateBefore!, to: -mateAfter! };
    reasons.push(`HASTENS_MATE ${-mateBefore!}->${-mateAfter!}`);
    const floor: MoveClass = mateAfter === -1 || (mateAfter === -2 && closer >= RULES.hastensMateInTwoBy) ? 'mistake' : 'good';
    if (SEVERITY[cls] < SEVERITY[floor]) cls = floor;
  }
  // Giving away material. Win% flattens in lost (and won) positions, so a piece
  // left to be taken there barely moves it; the material itself is the lesson.
  let material: MaterialSwing | undefined;
  const bestCp = moverCp(best, color);
  const afterCp = moverCp(after.lines[0], color);
  if (!isTopMove && best && after.lines[0] && bestCp !== undefined && afterCp !== undefined && !reasons.includes('ALLOWS_MATE')) {
    material = materialSwing(input.fenBefore, input.uci, best.pvUci, after.lines[0].pvUci);
    const drop = (bestCp - afterCp) / 100;
    // Only material the move gives away counts; not winning what the best line wins is a different lesson.
    const given = Math.min(material.gap, -material.played);
    let floor: MoveClass | undefined;
    if (given >= RULES.materialBlunderGap && drop >= RULES.materialBlunderDrop) floor = 'blunder';
    else if (given >= RULES.materialMistakeGap && drop >= RULES.materialMistakeDrop) floor = 'mistake';
    // Still winning easily afterwards: worth pointing out, not a Mistake.
    if (floor && afterWin >= RULES.decidedAbove) floor = 'inaccuracy';
    if (floor) {
      reasons.push(`LOSES_MATERIAL given=${given} drop=${drop.toFixed(1)}`);
      if (SEVERITY[cls] < SEVERITY[floor]) cls = floor;
    }
  }
  if (cls === 'miss') return result('miss', { material });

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
    const others = before.lines.map((l) => l.pvUci).filter((pv) => pv[0] && pv[0] !== input.uci);
    sacrifice = detectSacrifice(input.fenBefore, input.uci, after.lines[0]?.pvUci ?? [], others);
    if (sacrifice.isSacrifice) {
      reasons.push(`SACRIFICE net=${sacrifice.settledNet} offered=${sacrifice.offered}`);
      return result('brilliant', { sacrifice, material });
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
      return result('great', { sacrifice, material });
    }
  }

  // ---- Miss ----
  const prev = input.prev;
  // A move that throws the game away stays a Blunder even after an opponent's error.
  const missable = cls === 'inaccuracy' || cls === 'mistake' || (cls === 'blunder' && afterWin >= RULES.brilliantMinAfter);
  // Ending the game in a draw is what happened; "missed a chance" would hide it.
  if (prev && missable && !after.terminal && prev.loss >= THRESHOLDS.inaccuracy) {
    const winBeforeGift = forSide(evalWinWhite(prev.before), color);
    const opportunity = bestWin - winBeforeGift;
    const captured = afterWin - winBeforeGift;
    if (
      opportunity >= RULES.missMinOpportunity &&
      captured < RULES.missCaptureFraction * opportunity &&
      loss > THRESHOLDS.good &&
      afterWin >= winBeforeGift - RULES.missSlack &&
      (bestWin >= RULES.missWinning || lineMaterial(input.fenBefore, best?.pvUci ?? []).net >= RULES.missMaterial)
    ) {
      reasons.push(`MISS opportunity=${opportunity.toFixed(1)} captured=${captured.toFixed(1)}`);
      return result('miss', { sacrifice, miss: { opportunity, captured }, material });
    }
  }

  return result(cls, { sacrifice, material });
}
