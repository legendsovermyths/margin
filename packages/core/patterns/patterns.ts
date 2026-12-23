import { TIPS, type TipId } from '../explain/tips';
import type { GameSummary } from '../pipeline/passes/summary';
import { BECAUSE, type Because } from '../trainer/puzzles';
import type { Color } from '../types';

/**
 * What shows up again and again across a player's reviewed games. It reads
 * only the stored summaries. Something is called a pattern only when it is in
 * at least three games and one in five of them, and "more" or "less often than
 * before" only when chance alone would rarely produce the change.
 */
export interface Example {
  gameId: string;
  ply: number;
  playedAt: number;
}

export interface Pattern {
  tip: TipId;
  text: string;
  /** Games it came up in, out of the games looked at. */
  games: number;
  of: number;
  /** Win% points it cost altogether. */
  lost: number;
  /** Compared with the earlier half of the games. */
  trend?: 'less' | 'more';
  /** The costliest first, one per game. */
  examples: Example[];
}

export interface OpeningRecord {
  name: string;
  color: Color;
  won: number;
  drawn: number;
  lost: number;
  games: number;
  accuracy?: number;
  /** The move on which these games usually leave known theory. */
  leavesOn: number;
}

export interface Patterns {
  /** Reviewed games it rests on (the most recent ones), and how many it takes. */
  games: number;
  needed: number;
  /** Your reviewed games made by an older version, which don't say why each mistake happened. */
  outdated: string[];
  /** What costs you the most, at most three. */
  costs: Pattern[];
  /** Habits you used to need clearly more often. */
  fading: Pattern[];
  /** The finer point to look at next. */
  next?: Pattern;
  /** Plain facts about when and why mistakes come. */
  facts: string[];
  /** Good moves most players at your level miss. */
  finds: number;
}

/** Games looked back over, and the fewest that say anything. */
const WINDOW = 40;
export const NEEDED = 5;
const MIN_GAMES = 3;
const MIN_SHARE = 0.2;
/** Games in each half before two halves are compared. */
const MIN_HALF = 6;

type Mine = GameSummary & { myColor: Color };

/**
 * How likely it is to see `a` of `n`, or a more lopsided split, against `b` of
 * `m` if both halves were really the same (Fisher's exact test, one-sided).
 */
export function chance(a: number, n: number, b: number, m: number): number {
  const total = a + b;
  const logFact: number[] = [0];
  for (let i = 1; i <= n + m; i++) logFact.push(logFact[i - 1]! + Math.log(i));
  const choose = (x: number, y: number) => logFact[x]! - logFact[y]! - logFact[x - y]!;
  let p = 0;
  for (let k = a; k <= Math.min(n, total); k++) {
    if (total - k > m) continue;
    p += Math.exp(choose(n, k) + choose(m, total - k) - choose(n + m, total));
  }
  return Math.min(1, p);
}

function find(games: readonly Mine[], finer: boolean): Pattern[] {
  const by = new Map<TipId, { games: Map<string, Example & { lost: number }>; lost: number }>();
  for (const g of games) {
    for (const s of g.slips) {
      if (s.color !== g.myColor || !s.tip || !!s.finer !== finer) continue;
      const p = by.get(s.tip) ?? { games: new Map<string, Example & { lost: number }>(), lost: 0 };
      p.lost += s.lost;
      const e = p.games.get(g.gameId);
      if (!e || s.lost > e.lost) p.games.set(g.gameId, { gameId: g.gameId, ply: s.ply, playedAt: g.playedAt, lost: s.lost });
      by.set(s.tip, p);
    }
  }
  const half = Math.floor(games.length / 2);
  // `games` is newest first.
  const [late, early] = [games.slice(0, half), games.slice(-half)];
  return [...by].map(([tip, p]) => {
    const inHalf = (xs: readonly Mine[]) => xs.filter((g) => p.games.has(g.gameId)).length;
    const [l, e] = [inHalf(late), inHalf(early)];
    const trend = half < MIN_HALF ? undefined : chance(e, half, l, half) < 0.05 ? 'less' : chance(l, half, e, half) < 0.05 ? 'more' : undefined;
    const examples = [...p.games.values()].sort((a, b) => b.lost - a.lost || b.playedAt - a.playedAt).map(({ gameId, ply, playedAt }) => ({ gameId, ply, playedAt }));
    return { tip, text: TIPS[tip], games: p.games.size, of: games.length, lost: p.lost, ...(trend ? { trend } : {}), examples };
  });
}

/** `answers` are what the player said about their moments, in any order. */
export function patternsOf(summaries: readonly GameSummary[], answers: readonly (Because | undefined)[] = []): Patterns {
  const own = summaries.filter((s): s is Mine => !!s.myColor).sort((a, b) => b.playedAt - a.playedAt);
  const games = own.filter((s) => s.slips).slice(0, WINDOW);
  const outdated = own.filter((s) => !s.slips).map((s) => s.gameId);
  const base: Patterns = { games: games.length, needed: NEEDED, outdated, costs: [], fading: [], facts: [], finds: 0 };
  if (games.length < NEEDED) return base;

  const often = (p: Pattern) => p.games >= MIN_GAMES && p.games / p.of >= MIN_SHARE;
  const found = find(games, false);
  // One that is going away is good news, not something to work on.
  const costs = found.filter((p) => often(p) && p.trend !== 'less').sort((a, b) => b.lost - a.lost).slice(0, 3);
  const fading = found.filter((p) => p.trend === 'less');
  // Something already listed as a mistake is no next step.
  const next = find(games, true).filter((p) => often(p) && !costs.some((c) => c.tip === p.tip)).sort((a, b) => b.games - a.games || b.lost - a.lost)[0];

  // ---- When and why ----
  const facts: string[] = [];
  const slips = games.flatMap((g) => g.slips.filter((s) => s.color === g.myColor && !s.finer));
  const sum = (f: (g: Mine) => number) => games.reduce((n, g) => n + f(g), 0);
  if (slips.length >= 6) {
    const phase = (['opening', 'middlegame', 'endgame'] as const).map((p) => ({ p, n: slips.filter((s) => s.phase === p).length })).sort((a, b) => b.n - a.n)[0]!;
    if (phase.n / slips.length >= 0.5) facts.push(`${phase.n} of your ${slips.length} mistakes came in the ${phase.p}.`);
    const fast = sum((g) => g.fastErrors[g.myColor]);
    if (fast >= 5 && fast / slips.length >= 0.25) facts.push(`${fast} of your ${slips.length} mistakes were played in under two seconds.`);
    const rushed = sum((g) => g.timeTroubleErrors[g.myColor]);
    if (rushed >= 5 && rushed / slips.length >= 0.25) facts.push(`${rushed} of your ${slips.length} mistakes came when you were short of time.`);
  }
  const said = answers.filter((a): a is Because => !!a);
  if (said.length >= 5) {
    const top = BECAUSE.map((b) => ({ b, n: said.filter((x) => x === b.id).length })).sort((a, b) => b.n - a.n)[0]!;
    if (top.n / said.length >= 0.4) facts.push(`Asked what happened, you said “${top.b.label.toLowerCase()}” ${top.n} times out of ${said.length}.`);
  }
  return { ...base, costs, fading, ...(next ? { next } : {}), facts, finds: sum((g) => g.groups?.[g.myColor].credit ?? 0) };
}

/** "Italian Game: Two Knights Defense" and its other variations are one opening. */
export const openingFamily = (name: string) => name.split(':')[0]!.trim();

/** Results by opening and side, most played first. */
export function openingRecords(summaries: readonly GameSummary[]): OpeningRecord[] {
  const by = new Map<string, Mine[]>();
  for (const s of summaries) {
    if (!s.myColor || !s.opening || s.result === '*') continue;
    const key = `${s.myColor}:${openingFamily(s.opening)}`;
    by.set(key, [...(by.get(key) ?? []), s as Mine]);
  }
  return [...by.values()]
    .map((gs) => {
      const color = gs[0]!.myColor;
      const won = gs.filter((g) => g.result === (color === 'w' ? '1-0' : '0-1')).length;
      const drawn = gs.filter((g) => g.result === '1/2-1/2').length;
      const acc = gs.map((g) => g.accuracy[color]).filter((a): a is number => a !== undefined);
      const left = gs.map((g) => Math.floor(g.leftBookAtPly / 2) + 1).sort((a, b) => a - b);
      return {
        name: openingFamily(gs[0]!.opening!),
        color,
        won,
        drawn,
        lost: gs.length - won - drawn,
        games: gs.length,
        ...(acc.length ? { accuracy: acc.reduce((a, b) => a + b, 0) / acc.length } : {}),
        leavesOn: left[Math.floor((left.length - 1) / 2)]!,
      };
    })
    .sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
}

/** "3 won, 1 drawn, 2 lost". */
export function recordText(r: Pick<OpeningRecord, 'won' | 'drawn' | 'lost'>): string {
  return [r.won && `${r.won} won`, r.drawn && `${r.drawn} drawn`, r.lost && `${r.lost} lost`].filter(Boolean).join(', ');
}

/** Your results in the opening of one game, on the side you had, this game included: "3 won, 1 lost" and the move theory usually ends on. */
export function openingRecord(summaries: readonly GameSummary[], opening: string | undefined, me: Color | undefined): OpeningRecord | undefined {
  if (!opening || !me) return undefined;
  const r = openingRecords(summaries).find((x) => x.color === me && x.name === openingFamily(opening));
  // One game is no record.
  return r && r.games > 1 ? r : undefined;
}
