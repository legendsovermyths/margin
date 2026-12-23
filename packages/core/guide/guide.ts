import { pointsLost } from '../classify/agreement';
import { isError, type Classification } from '../classify/classify';
import { composeBubble, peersLine } from '../explain/bubble';
import type { ExplainFacts } from '../explain/facts';
import { TIPS, takeaway, tipFor } from '../explain/tips';
import type { GameSummary } from '../pipeline/passes/summary';
import type { Color, Game, Ply, StopAt, TimeClass } from '../types';

/**
 * What a review opens with and walks through: what decided the game, one
 * thing the player did well, and at most three moments worth working on.
 * Pure, so both apps say the same.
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

/** "23. Qg4" or "23… c5". */
const label = (p: GuideInput['plies'][number]) => `${p.moveNumber}${p.color === 'w' ? '.' : '…'} ${p.san}`;
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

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
    const findable = m.peers?.share ?? 0.5;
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

// ---- What decided it ----

/** The winner's chances never fall below this again once the game is decided. */
const AHEAD = 65;
const WINNING = 80;

/** One sentence on what decided the game, or undefined for an unfinished one. */
export function whatDecided(g: GuideInput): string | undefined {
  const { result, myColor: me, termination = '' } = g.game;
  const n = g.plies.length;
  if (result === '*' || g.winsWhite.length <= n || n === 0) return undefined;
  const who = (c: Color) => (me ? (c === me ? 'you' : 'your opponent') : (c === 'w' ? g.game.white : g.game.black).name);
  const be = (c: Color) => (c === me ? 'were' : 'was');
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const at = (c: Color, i: number) => (c === 'w' ? g.winsWhite[i]! : 100 - g.winsWhite[i]!);

  if (result === '1/2-1/2') {
    // The last time either side was winning, and the move that let it go.
    const ahead = (['w', 'b'] as const).find((x) => at(x, n) >= WINNING + 5);
    if (ahead) return `${cap(who(ahead))} ${be(ahead)} winning when the game ended in a draw.`;
    for (let i = n - 1; i >= 0; i--) {
      const c = (['w', 'b'] as const).find((x) => at(x, i) >= WINNING + 5);
      if (!c) continue;
      const p = g.plies[i]!;
      if (at(c, i + 1) < WINNING && p.color === c) return `${cap(who(c))} ${be(c)} winning until ${label(p)}, which let the game slip to a draw.`;
      return `${cap(who(c))} ${be(c)} winning, but the game ended in a draw.`;
    }
    return 'Neither side was ever clearly winning.';
  }

  const w: Color = result === '1-0' ? 'w' : 'b';
  const l = other(w);
  const end = at(w, n);
  if (/time|abandon/i.test(termination) && end < AHEAD) {
    const stood = end <= 100 - WINNING ? `in a position ${who(l)} ${be(l)} winning` : end <= 100 - AHEAD ? `in a position that was better for ${who(l)}` : 'in a position that was about even';
    return /abandon/i.test(termination) ? `${cap(who(l))} left the game ${stood}.` : `${cap(who(l))} ran out of time ${stood}.`;
  }
  if (end < AHEAD) {
    const stood = end <= 100 - AHEAD ? `better for ${who(l)}` : 'about even';
    // Only what the game itself says: a PGN without a reason may have ended any way.
    return /resign/i.test(termination) ? `${cap(who(l))} resigned, though the position was still ${stood}.` : `The game ended with the position still ${stood}.`;
  }

  let last = n - 1;
  while (last > 0 && at(w, last) >= AHEAD) last--;
  if (at(w, last) >= AHEAD) return undefined;
  const p = g.plies[last]!;
  // Told from the reader's side, else the winner's.
  const s = me ?? w;
  const state = (i: number) => {
    const x = at(s, i);
    if (x < AHEAD && x > 100 - AHEAD) return 'it was about even';
    return `${who(s)} ${be(s)} ${x >= WINNING ? 'winning' : x >= AHEAD ? 'better' : x > 100 - WINNING ? 'worse' : 'losing'}`;
  };
  if (p.color === l && isError(g.moves[last]!.cls)) return `The game turned on ${label(p)}. Before it, ${state(last)}; after it, ${state(last + 1)}.`;
  return `From ${label(p)} on, ${who(w)} ${be(w)} ahead to the end.`;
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

// ---- What went well ----

export interface WentWell {
  ply: number;
  text: string;
}

/** One thing the player did well: an award, a find most would miss, a tactic that won something, or a long run of good moves. */
export function wentWell(g: GuideInput, side: Color): WentWell | undefined {
  const me = g.game.myColor;
  const persp = !me ? 'neutral' : side === me ? 'you' : 'opponent';
  let best: { ply: number; score: number } | undefined;
  g.moves.forEach((m, i) => {
    const f = g.facts[i];
    if (g.plies[i]!.color !== side || !f || isError(m.cls)) return;
    const gain = Math.max(0, ...f.motifsPlayed.map((x) => x.gain ?? 0));
    const score =
      m.cls === 'brilliant' ? 100
      : m.cls === 'great' ? 80
      : m.group === 'credit' ? 60 + 20 * (1 - (m.peers?.share ?? 1))
      : f.matesIn === 0 ? 50
      : gain >= 3 ? 40 + gain
      : 0;
    if (score && (!best || score > best.score)) best = { ply: i, score };
  });
  if (best) {
    const { ply } = best;
    const f = g.facts[ply]!;
    const b = composeBubble(f, { perspective: persp });
    // Its own sentence, and how many at this level find it when that is what makes it good.
    const rare = f.peers && !f.peers.atLeast && f.peers.share < 0.5 && !b.note ? ` ${peersLine(f.peers, persp)}` : '';
    return { ply, text: `${label(g.plies[ply]!)}: ${b.sentence}${b.note ? ` ${b.note}` : rare}` };
  }
  // A run of good moves, once the opening is over.
  let run: { from: number; n: number } | undefined;
  let from = -1;
  let n = 0;
  g.moves.forEach((m, i) => {
    if (g.plies[i]!.color !== side) return;
    if (!isError(m.cls) && m.cls !== 'book' && m.cls !== 'forced' && m.loss * 100 <= 2) {
      if (!n) from = i;
      n++;
      if (!run || n > run.n) run = { from, n };
    } else if (m.cls !== 'forced') n = 0;
  });
  if (!run || run.n < 5) return undefined;
  const who = persp === 'you' ? 'You played' : persp === 'opponent' ? 'Your opponent played' : `${(side === 'w' ? g.game.white : g.game.black).name} played`;
  return { ply: run.from, text: `${who} ${run.n} good moves in a row from move ${g.plies[run.from]!.moveNumber}.` };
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
