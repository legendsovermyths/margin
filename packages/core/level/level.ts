import { capturedRole, lineMaterial } from '../chess/line';
import { atLeastItsCost, THRESHOLDS, type Classification } from '../classify/classify';
import type { EngineEval, MoveClass } from '../types';
import { forSide, lineWinWhite } from '../maths/winprob';

/** What players of the same rating do in a position, from the human model. */
export interface Peers {
  /** Share (0..1) who would play one of the good moves. */
  share: number;
  /** Share who would play the move that was played. */
  played: number;
  /** Share who would play a move the engine rates far above the one played (LEVEL_RULES.muchBetter). */
  better?: number;
  /** The engine showed only good moves, so there may be more of them and `share` is a minimum. */
  atLeast?: true;
}

/**
 * How a move matters to this player.
 * - `work`: an error worth working on.
 * - `finer`: something was better, but it was small or few players at this level would see it. Never an error.
 * - `habit`: a free piece or a quick mate was missed in a game that was won anyway.
 * - `credit`: a good move most players at this level miss.
 */
export type LevelGroup = 'work' | 'finer' | 'habit' | 'credit';

export const LEVEL_RULES = {
  /** A move this close to the best one (win%) is a good move. */
  goodWithin: 2,
  /** An error counts when at least this share would have found a good move. */
  findable: 0.25,
  /** Win% points that make another move much better than the one played, whether or not it is the best. */
  muchBetter: 10,
  /** A good move that at most this share finds earns credit. */
  credit: 0.4,
  /** Great: at most this share finds the only good move. */
  great: 0.5,
  /** Brilliant: at most this share finds any good move. */
  brilliant: 0.25,
  /** Below this rating (Lichess scale; about 1200 on chess.com) an inaccuracy counts only if it missed a piece. */
  inaccuraciesFrom: 1562,
  piece: 3,
  /** Win% points (on whichever curve makes more of it) a move must lose to be worth a finer point. */
  finerFrom: 5,
  /** The longest mate that is there to be seen. */
  quickMate: 2,
  /** A game counts as won anyway from this win% after the move. */
  wonAnyway: 85,
} as const;

const PLIES = 8;

/** The moves worth finding in a position, and whether the engine may have left some out. */
export function goodMoves(before: EngineEval, color: 'w' | 'b', legalMoves: number): { moves: string[]; complete: boolean } {
  const win = before.lines.map((l) => forSide(lineWinWhite(l), color));
  const good = before.lines.filter((l, i) => l.pvUci[0] && win[0]! - win[i]! <= LEVEL_RULES.goodWithin);
  return { moves: good.map((l) => l.pvUci[0]!), complete: good.length < before.lines.length || before.lines.length >= legalMoves };
}

/** Combine the engine's good moves with how likely each is for this player. */
export function peersFor(probs: Readonly<Record<string, number>>, before: EngineEval, color: 'w' | 'b', uci: string, isGood: boolean, legalMoves: number, afterWin?: number): Peers {
  const { moves, complete } = goodMoves(before, color, legalMoves);
  const all = new Set(isGood ? [...moves, uci] : moves);
  const share = [...all].reduce((a, m) => a + (probs[m] ?? 0), 0);
  const far = afterWin === undefined ? [] : before.lines.filter((l) => l.pvUci[0] && l.pvUci[0] !== uci && forSide(lineWinWhite(l), color) - afterWin >= LEVEL_RULES.muchBetter);
  const better = far.reduce((a, l) => a + (probs[l.pvUci[0]!] ?? 0), 0);
  return { share: Math.min(1, share), played: probs[uci] ?? 0, ...(better ? { better: Math.min(1, better) } : {}), ...(complete ? {} : { atLeast: true as const }) };
}

/** What the engine's lines show was at stake: a mate, a proven result, or points of material. */
export interface Stake {
  /** Something a player can point at: a mate, a result, or at least a pawn. */
  concrete: boolean;
  /** Points the best line wins, counting trades fairly. */
  bestGain: number;
  /** The best move itself takes a piece and keeps it. */
  freePiece: boolean;
}

function takesPiece(fen: string, uci: string | undefined): boolean {
  const role = uci ? capturedRole(fen, uci) : undefined;
  return !!role && role !== 'pawn';
}

export function stakeOf(c: Classification, fenBefore: string, uci: string, before: EngineEval, after: EngineEval): Stake {
  const best = lineMaterial(fenBefore, before.lines[0]?.pvUci ?? [], PLIES).net;
  const played = lineMaterial(fenBefore, [uci, ...(after.lines[0]?.pvUci ?? [])], PLIES).net;
  const mate = before.lines[0]?.mateWhite !== undefined || after.lines[0]?.mateWhite !== undefined;
  const result = !!after.terminal || c.reasons.some((r) => r.startsWith('TB_THROWS'));
  return { concrete: mate || result || best - played >= 1, bestGain: best, freePiece: before.lines[0]?.mateWhite === undefined && best - played >= LEVEL_RULES.piece && takesPiece(fenBefore, before.lines[0]?.pvUci[0]) };
}

export interface LevelInput {
  /** The player's rating on the Lichess scale. */
  rating: number;
  /** The move played is itself one of the good moves. */
  isGood: boolean;
  peers?: Peers | null;
  stake: Stake;
  /** Full strictness: awards still use the peers, but no error is let off. */
  strict: boolean;
}

const good = (c: MoveClass) => c === 'best' || c === 'excellent' || c === 'great' || c === 'brilliant';

/** A Miss has to be a concrete chance. Without one, it is graded by what it cost. */
function concreteMiss(c: Classification, stake: Stake): Classification {
  if (c.cls !== 'miss' || stake.concrete) return c;
  return { ...c, cls: c.gradeLoss > THRESHOLDS.inaccuracy ? 'mistake' : 'inaccuracy', miss: undefined, reasons: [...c.reasons, 'MISS_NOT_CONCRETE'] };
}

/** Is this error one to work on at this level? */
function counts(c: Classification, x: LevelInput & { peers: Peers }): boolean {
  const findable = x.peers.share >= LEVEL_RULES.findable || !!x.peers.atLeast;
  const { concrete, bestGain } = x.stake;
  // Few may find the best move while most would play something far better than this.
  const avoidable = findable || (x.peers.better ?? 0) >= LEVEL_RULES.findable;
  if (c.cls === 'mistake' || c.cls === 'blunder') return concrete || avoidable;
  if (c.cls === 'miss') return avoidable;
  if (!findable) return false;
  return x.rating >= LEVEL_RULES.inaccuraciesFrom || (concrete && bestGain >= LEVEL_RULES.piece);
}

function quickMateMissed(c: Classification): boolean {
  return c.reasons.some((r) => {
    const m = /^(?:MISSED_MATE|SLOWER_MATE) (\d+)/.exec(r);
    return !!m && Number(m[1]) <= LEVEL_RULES.quickMate;
  });
}

/** Judge a graded move by what players at this level do. */
export function applyLevel(c: Classification, x: LevelInput): Classification {
  const { peers } = x;
  if (!peers || c.cls === 'book' || c.cls === 'forced') return c;
  let out: Classification = concreteMiss({ ...c, peers }, x.stake);

  // Awards are for moves that are hard to find, not only for being right.
  const rare = (max: number) => !peers.atLeast && peers.share <= max;
  if (out.cls === 'brilliant' && !rare(LEVEL_RULES.brilliant)) out = { ...out, cls: out.isTopMove ? 'best' : 'excellent' };
  if (out.cls === 'great' && !rare(LEVEL_RULES.great)) out = { ...out, cls: 'best' };

  const habit = !c.isTopMove && (!x.isGood || quickMateMissed(out)) && out.afterWin >= LEVEL_RULES.wonAnyway && peers.share >= LEVEL_RULES.findable && (quickMateMissed(out) || (x.stake.freePiece && x.stake.concrete));

  if (out.cls === 'inaccuracy' || out.cls === 'mistake' || out.cls === 'miss' || out.cls === 'blunder') {
    if (x.strict || counts(out, { ...x, peers })) return { ...out, group: 'work' };
    // Let off for the level, but not below what it cost.
    const cost = habit ? undefined : atLeastItsCost({ ...out, cls: 'good', miss: undefined });
    if (cost && cost.cls !== 'good') return { ...cost, was: out.cls === cost.cls ? undefined : out.cls, group: 'work' };
    return { ...out, cls: 'good', was: out.cls, miss: undefined, group: habit ? 'habit' : 'finer', reasons: [...out.reasons, `LEVEL ${out.cls}`] };
  }
  if (habit) return { ...out, group: 'habit' };
  // A small difference is nobody's lesson; one that a strong player would call an error may be.
  if (out.cls === 'good' && !out.matedAnyway && !peers.atLeast && Math.max(c.loss, c.gradeLoss) * 100 >= LEVEL_RULES.finerFrom) return { ...out, group: 'finer' };
  const decided = c.bestWin >= 97 || c.bestWin <= 3;
  if (x.isGood && good(out.cls) && !decided && rare(LEVEL_RULES.credit)) return { ...out, group: 'credit' };
  return out;
}

/** The marks a move list shows beside the grades: only for the owner's moves, when it is known whose they are. */
export function levelMark(m: Pick<Classification, 'group'> | undefined, color: 'w' | 'b', myColor?: 'w' | 'b'): 'finer' | 'credit' | undefined {
  if (!m?.group || (myColor && myColor !== color)) return undefined;
  return m.group === 'credit' ? 'credit' : m.group === 'work' ? undefined : 'finer';
}
