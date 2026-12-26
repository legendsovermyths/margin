import type { EngineEval, EngineLine, MoveClass } from '../types';
import { SEVERITY, THRESHOLDS, isError, type Classification } from './classify';

/** Win% points lost, on whichever curve makes more of it. */
export const pointsLost = (c: Pick<Classification, 'loss' | 'gradeLoss'>) => Math.max(c.loss, c.gradeLoss) * 100;

/** A quick search can't be trusted on these moves: errors, awards, and anything that might be an error. */
export function isDoubtful(c: Classification): boolean {
  if (c.cls === 'book' || c.cls === 'forced') return false;
  if (isError(c.cls) || c.cls === 'brilliant' || c.cls === 'great') return true;
  return [c.loss, c.gradeLoss].some((l) => l > 0.03);
}

/** Losses in this range (win% points) get a second opinion: below, it's no error; above, no search will change that. */
const DUEL_FROM = 3.5;
const DUEL_TO = 25;

/** Is this grade worth a second, separate search? Not when it rests on an exact result. */
export function needsDuel(c: Classification, after: EngineEval): boolean {
  if (c.cls === 'book' || c.cls === 'forced' || c.isTopMove || after.terminal) return false;
  if (c.reasons.some((r) => r.startsWith('TB_'))) return false;
  if (Math.min(c.loss, c.gradeLoss) * 100 > DUEL_TO) return false;
  return isError(c.cls) || !!c.hastensMate || pointsLost(c) > DUEL_FROM;
}

/** The played move's line from a duel, as an evaluation of the position after it. */
export function duelAfter(duel: EngineEval, uci: string, color: 'w' | 'b'): EngineEval | undefined {
  const line = duel.lines.find((l) => l.pvUci[0] === uci);
  if (!line) return undefined;
  let mateWhite = line.mateWhite;
  // Mate counts are the mating side's moves, and this one has now been played.
  if (mateWhite !== undefined && mateWhite > 0 === (color === 'w')) mateWhite -= Math.sign(mateWhite);
  const after: EngineLine = { ...line, rank: 1, mateWhite, pvUci: line.pvUci.slice(1) };
  return { ...duel, lines: [after] };
}

/** Does the duel show that even the best move gets mated? Then no move could have avoided it. */
export function matedAnyway(duel: EngineEval, color: 'w' | 'b'): boolean {
  const m = duel.lines[0]?.mateWhite;
  return m !== undefined && m !== 0 && m < 0 === (color === 'w');
}

/** No search is exact to half a point of win%, so an error has to be over the line by more than that. */
const MARGIN = 0.005;

/** An error for a reason of its own, or by more than a search can be off. */
function clearError(c: Classification): boolean {
  if (!isError(c.cls)) return false;
  return c.gradeLoss > THRESHOLDS.good + MARGIN || c.reasons.some((r) => /^(?:LOSES_MATERIAL|ALLOWS_MATE|MISSED_MATE|SLOWER_MATE)/.test(r));
}

/**
 * Two searches, one verdict. A move is an error only when both say so, and
 * then it gets the milder of the two grades. When they disagree about whether
 * it is an error at all, it isn't called one: it's a close call.
 */
export function agree(c: Classification, second: Classification): Classification {
  const mine = clearError(c);
  const theirs = clearError(second);
  if (mine && theirs) return SEVERITY[second.cls] < SEVERITY[c.cls] ? { ...c, cls: second.cls, miss: second.miss, reasons: [...c.reasons, `MILDER ${c.cls}`] } : c;
  if (!isError(c.cls) && !isError(second.cls)) return c;
  const cls: MoveClass = isError(c.cls) ? 'good' : c.cls;
  return { ...c, cls, miss: undefined, closeCall: true, reasons: [...c.reasons, `CLOSE_CALL ${isError(c.cls) ? c.cls : second.cls}`] };
}
