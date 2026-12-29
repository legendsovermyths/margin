import { pointsLost } from '../classify/agreement';
import { isError, type Classification } from '../classify/classify';
import type { ExplainFacts } from '../explain/facts';
import { TIPS, takeaway, tipFor } from '../explain/tips';
import type { GameSummary } from '../pipeline/passes/summary';
import type { Color, Game, Ply, StopAt, TimeClass } from '../types';

/**
 * What a review walks through and leaves the player with: at most three moments
 * worth working on, one habit, and accuracy in context. How the game went is
 * told by core/story. Pure, so both apps say the same.
 */
export interface GuideInput {
  game: Pick<Game, 'result' | 'termination' | 'white' | 'black' | 'myColor'>;
  plies: readonly Pick<Ply, 'san' | 'color' | 'moveNumber'>[];
  /** White's winning chances (0–100) before the first move and after each one. */
  winsWhite: readonly number[];
  moves: readonly Classification[];
  facts: readonly ExplainFacts[];
}

export const MAX_GUIDED = 3;

// ---- The moments ----

/**
 * The errors that can teach the most: costly, findable by players at this
 * level, and with a reason that can be put into words. In game order. After a
 * game without any, `finer` is true and they are finer points instead.
 */
export function guidedMoments(g: GuideInput): { plies: number[]; finer: boolean } {
  const errors = pickMoments(g, (m) => isError(m.cls) && m.group !== 'habit');
  if (errors.length || !g.game.myColor) return { plies: errors, finer: false };
  // Nothing was a mistake for this level: the finer points that cost the most.
  const finer = pickMoments(g, (m) => m.group === 'finer');
  return { plies: finer, finer: finer.length > 0 };
}

function pickMoments(g: GuideInput, wanted: (m: Classification) => boolean): number[] {
  const me = g.game.myColor;
  const scored = g.moves.flatMap((m, i) => {
    if (!wanted(m) || (me && g.plies[i]!.color !== me)) return [];
    const findable = m.peers ? Math.max(m.peers.share, m.peers.better ?? 0) : 0.5;
    const clear = g.facts[i] && tipFor(g.facts[i]!) ? 1 : 0.6;
    return [{ i, score: pointsLost(m) * (0.35 + findable) * clear }];
  });
  const out: number[] = [];
  for (const s of scored.sort((a, b) => b.score - a.score)) {
    if (out.length >= MAX_GUIDED) break;
    // Two errors in a row are usually one story.
    if (out.some((i) => Math.abs(i - s.i) <= 2)) continue;
    out.push(s.i);
  }
  return out.sort((a, b) => a - b);
}

// ---- What to take away ----

export interface Takeaway {
  tip: string;
  /** Where it would have helped, as positions after those moves. */
  plies: number[];
  /** "You've needed this in 4 of your last 10 games." */
  history?: string;
}

/** Games looked back over, and the least that say anything. */
const RECENT = 10;
const ENOUGH = 3;

/**
 * The one habit to take from a game, tied to the player's own recent games.
 * `recent` holds the summaries of other reviewed games, in any order.
 */
export function takeawayFrom(g: GuideInput, recent: readonly Pick<GameSummary, 'playedAt' | 'myColor' | 'slips'>[], playedAt = Infinity): Takeaway | undefined {
  const me = g.game.myColor;
  if (!me) return undefined;
  const best = takeaway(g.facts, me === 'w' ? 'White' : 'Black');
  if (!best) return undefined;
  const before = recent
    .filter((s) => s.myColor && s.slips && s.playedAt < playedAt)
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, RECENT - 1);
  const times = before.filter((s) => s.slips.some((x) => x.color === s.myColor && !x.finer && x.tip === best.tip)).length;
  const history = times + 1 >= ENOUGH ? `It would have helped in ${times + 1} of your last ${before.length + 1} reviewed games.` : undefined;
  return { tip: TIPS[best.tip], plies: best.plies, ...(history ? { history } : {}) };
}

// ---- Accuracy in context ----

/**
 * The middle half of accuracies (25th to 75th percentile) by rating on the
 * Lichess scale: [rating, low, high]. From 394,000 player-sides of analysed
 * Lichess games (accuracy worked out exactly as Margin does). One game's
 * accuracy says little, and the width of these ranges is why.
 */
const USUAL: Record<'bullet' | 'blitz' | 'rapid', readonly (readonly [number, number, number])[]> = {
  bullet: [[800, 53, 80], [1000, 57, 81], [1200, 58, 82], [1400, 60, 82], [1600, 62, 84], [1800, 64, 84], [2000, 66, 85], [2200, 68, 85], [2400, 70, 86]],
  blitz: [[600, 50, 78], [800, 53, 80], [1000, 57, 81], [1200, 59, 82], [1400, 63, 83], [1600, 66, 85], [1800, 70, 86], [2000, 72, 88], [2200, 74, 89], [2400, 78, 90]],
  rapid: [[600, 46, 76], [800, 49, 78], [1000, 54, 81], [1200, 59, 82], [1400, 64, 84], [1600, 67, 85], [1800, 71, 87], [2000, 74, 89], [2200, 78, 92], [2400, 83, 95]],
};

/** The accuracy half of all games at this rating (Lichess scale) fall within; undefined outside the measured ratings. */
export function usualAccuracy(rating: number | undefined, timeClass: TimeClass): [number, number] | undefined {
  const table = USUAL[timeClass === 'bullet' || timeClass === 'blitz' ? timeClass : 'rapid'];
  if (rating === undefined || rating < table[0]![0] - 100 || rating > 2500) return undefined;
  const k = Math.max(1, table.findIndex(([r]) => r >= rating));
  const [a, b] = rating >= table.at(-1)![0] ? [table.at(-1)!, table.at(-1)!] : [table[k - 1]!, table[k]!];
  const t = b[0] === a[0] ? 0 : Math.max(0, Math.min(1, (rating - a[0]) / (b[0] - a[0])));
  return [Math.round(a[1] + t * (b[1] - a[1])), Math.round(a[2] + t * (b[2] - a[2]))];
}

/** "usual at your level (54–81%)", "higher than usual at your level (54–81%)". */
export function accuracyContext(accuracy: number | undefined, rating: number | undefined, timeClass: TimeClass, mine: boolean): string | undefined {
  const usual = usualAccuracy(rating, timeClass);
  if (!usual || accuracy === undefined) return undefined;
  const [lo, hi] = usual;
  const where = accuracy > hi ? 'higher than usual' : accuracy < lo ? 'lower than usual' : 'usual';
  return `${where} at ${mine ? 'your' : 'this'} level (${lo}–${hi}%)`;
}

// ---- Where Next stops ----

export const STOPS: readonly { id: StopAt; label: string }[] = [
  { id: 'key', label: 'Key moments' },
  { id: 'mistakes', label: 'Your mistakes' },
  { id: 'all', label: 'Mistakes, finer points and good finds' },
];

/** Plies Next stops at, in order. Without a side of your own, both sides count. */
export function stopsAt(mode: StopAt, moves: readonly Classification[], colors: readonly Color[], keyMoments: readonly number[], me?: Color): number[] {
  if (mode === 'key') return [...keyMoments].sort((a, b) => a - b);
  return moves.flatMap((m, i) => ((!me || colors[i] === me) && (isError(m.cls) || (mode === 'all' && (m.group === 'finer' || m.group === 'credit'))) ? [i] : []));
}

export const readStop = (v: unknown): StopAt => (v === 'mistakes' || v === 'all' ? v : 'key');
