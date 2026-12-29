import type { GameSummary } from '../pipeline/passes/summary';
import { openingFamily } from '../patterns/patterns';
import type { MotifKind } from '../tactics/motifs';
import type { TimeClass } from '../types';
import type { OwnGame, RatedGame } from '../journey/ratings';
import { scoreOf } from '../journey/ratings';
import { fisher } from './chance';

/** Your results split every way that may say something, with a word only where chance alone would rarely do it. */
export interface StatRow {
  label: string;
  games: number;
  won: number;
  drawn: number;
  lost: number;
  accuracy?: number;
}

export interface StatGroup {
  id: string;
  title: string;
  rows: StatRow[];
  /** Said when one row differs from the rest by more than chance. */
  note?: string;
}

export interface CountGroup {
  id: string;
  title: string;
  rows: { label: string; count: number }[];
}

export interface StatFilter {
  timeClass?: TimeClass;
  /** Only the last so many days. */
  days?: number;
}

export interface StatsInput {
  games: readonly OwnGame[];
  rated: readonly RatedGame[];
  summaries: readonly GameSummary[];
  now: number;
}

export interface Stats {
  games: number;
  reviewed: number;
  groups: StatGroup[];
  counts: CountGroup[];
}

interface Row {
  g: OwnGame;
  score: 0 | 0.5 | 1;
  s?: GameSummary;
  r?: RatedGame;
  /** The result of your game before this one, when it was in the same sitting. */
  prev?: 0 | 0.5 | 1;
  /** First, second, third game of a sitting, when the time is known. */
  nth?: number;
  start?: number;
}

/** When a game began: chess.com's own time is when it ended. Undefined for a PGN that only gives the day. */
function startOf(g: OwnGame): number | undefined {
  const [day, time] = [g.headers?.UTCDate, g.headers?.UTCTime];
  const at = day && time ? Date.parse(`${day.replaceAll('.', '-')}T${time}Z`) : NaN;
  if (at <= g.playedAt) return at;
  return g.source === 'chesscom' || g.headers?.UTCTime || g.headers?.StartTime || g.headers?.EndTime ? g.playedAt : undefined;
}

/** A longer break than this starts a new sitting. */
const SITTING = 45 * 60_000;
/** Games in a row and outside it before the two are compared. */
const COMPARE = 10;
/** With this many comparisons on one screen, 1 in 20 would find something by luck. */
const RARELY = 0.01;
const DAY = 86_400_000;

const STRONGER = 25;

/** Splits a group is made of; games that fit none are left out. */
type Split = (x: Row) => string | undefined;

const SPLITS: { id: string; title: string; order?: string[]; most?: number; by: Split }[] = [
  { id: 'color', title: 'By colour', order: ['White', 'Black'], by: (x) => (x.g.myColor === 'w' ? 'White' : 'Black') },
  {
    id: 'opponent', title: 'By opponent', order: ['Rated higher', 'About equal', 'Rated lower'],
    by: ({ r }) => (r?.theirs === undefined || r.before === undefined ? undefined : r.theirs - r.before >= STRONGER ? 'Rated higher' : r.before - r.theirs >= STRONGER ? 'Rated lower' : 'About equal'),
  },
  {
    id: 'hour', title: 'By time of day', order: ['Morning', 'Afternoon', 'Evening', 'Night'],
    by: ({ start }) => {
      if (start === undefined) return undefined;
      const h = new Date(start).getHours();
      return h < 5 || h >= 22 ? 'Night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening';
    },
  },
  { id: 'sitting', title: 'In one sitting', order: ['First game', 'Second', 'Third or later'], by: (x) => (!x.nth ? undefined : x.nth === 1 ? 'First game' : x.nth === 2 ? 'Second' : 'Third or later') },
  { id: 'after', title: 'Straight after', order: ['A win', 'A loss'], by: (x) => (x.prev === 1 ? 'A win' : x.prev === 0 ? 'A loss' : undefined) },
  { id: 'length', title: 'By length', order: ['Up to 20 moves', '21 to 40', 'Over 40'], by: ({ s }) => (!s ? undefined : s.plyCount <= 40 ? 'Up to 20 moves' : s.plyCount <= 80 ? '21 to 40' : 'Over 40') },
  {
    id: 'castling', title: 'By castling', order: ['Castled by move 10', 'Castled later', 'Never castled'],
    by: ({ s, g }) => {
      if (!s?.play || s.plyCount < 30) return undefined;
      const m = s.play[g.myColor!].castled;
      return !m ? 'Never castled' : m <= 10 ? 'Castled by move 10' : 'Castled later';
    },
  },
  {
    id: 'clock', title: 'By the clock at the end', order: ['More time than them', 'Less time than them'],
    by: ({ s, g }) => {
      const [a, b] = [s?.play?.[g.myColor!].leftMs, s?.play?.[g.myColor === 'w' ? 'b' : 'w'].leftMs];
      return a === undefined || b === undefined ? undefined : a >= b ? 'More time than them' : 'Less time than them';
    },
  },
  { id: 'opening', title: 'By opening', most: 10, by: ({ s, g }) => (s?.opening ? `${openingFamily(s.opening)}, ${g.myColor === 'w' ? 'White' : 'Black'}` : undefined) },
];

const MOTIF: Partial<Record<MotifKind, string>> = {
  hanging: 'Loose pieces', fork: 'Forks', pin: 'Pins', skewer: 'Skewers', 'discovered-attack': 'Discovered attacks', 'discovered-check': 'Discovered checks', mate: 'Checkmates', 'mate-threat': 'Threats of mate', 'back-rank-mate': 'Back-rank mates',
  trapped: 'Trapped pieces', 'removes-defender': 'Taking the defender', deflection: 'Deflections', attraction: 'Luring a piece', 'in-between': 'In-between moves',
};

function rowOf(label: string, xs: readonly Row[]): StatRow {
  const acc = xs.flatMap((x) => x.s?.accuracy[x.g.myColor!] ?? []);
  return {
    label,
    games: xs.length,
    won: xs.filter((x) => x.score === 1).length,
    drawn: xs.filter((x) => x.score === 0.5).length,
    lost: xs.filter((x) => x.score === 0).length,
    ...(acc.length ? { accuracy: acc.reduce((a, b) => a + b, 0) / acc.length } : {}),
  };
}

const share = (r: Pick<StatRow, 'won' | 'games'>) => `${Math.round((100 * r.won) / r.games)}%`;

/** The row that stands out most from the others together, if any does. */
function noteOf(rows: readonly StatRow[]): string | undefined {
  const all = rows.reduce((a, r) => ({ won: a.won + r.won, games: a.games + r.games }), { won: 0, games: 0 });
  let best: { p: number; text: string } | undefined;
  for (const r of rows) {
    const rest = { won: all.won - r.won, games: all.games - r.games };
    if (r.games < COMPARE || rest.games < COMPARE) continue;
    const p = 2 * Math.min(fisher(r.won, r.games, rest.won, rest.games), fisher(rest.won, rest.games, r.won, r.games));
    // Looking at every row gives luck as many chances.
    if (p * rows.length > RARELY || (best && p >= best.p)) continue;
    best = { p, text: `${r.label}: you win ${share(r)}, against ${share(rest)} otherwise. That is more than chance.` };
  }
  return best?.text;
}

export function statsOf(i: StatsInput, f: StatFilter = {}): Stats {
  const reviews = new Map(i.summaries.map((s) => [s.gameId, s]));
  const ratings = new Map(i.rated.map((r) => [r.gameId, r]));
  const played = i.games.filter((g) => scoreOf(g) !== undefined && g.playedAt).sort((a, b) => a.playedAt - b.playedAt);
  let nth = 0;
  const rows = played
    .map((g, k): Row => {
      const before = played[k - 1];
      const start = startOf(g);
      const same = !!before && start !== undefined && startOf(before) !== undefined && start - before.playedAt < SITTING;
      nth = same ? nth + 1 : 1;
      return { g, score: scoreOf(g)!, s: reviews.get(g.id), r: ratings.get(g.id), ...(start === undefined ? {} : { start, nth }), ...(same ? { prev: scoreOf(before)! } : {}) };
    })
    .filter((x) => (!f.timeClass || x.g.timeClass === f.timeClass) && (!f.days || i.now - x.g.playedAt <= f.days * DAY));

  const groups = SPLITS.flatMap(({ id, title, order, most, by }): StatGroup[] => {
    const parts = new Map<string, Row[]>();
    for (const x of rows) {
      const k = by(x);
      if (k) parts.set(k, [...(parts.get(k) ?? []), x]);
    }
    const labels = order ? order.filter((k) => parts.has(k)) : [...parts.keys()].sort((a, b) => parts.get(b)!.length - parts.get(a)!.length || a.localeCompare(b));
    const all = labels.map((k) => rowOf(k, parts.get(k)!));
    const note = noteOf(all);
    return all.length ? [{ id, title, rows: all.slice(0, most ?? all.length), ...(note ? { note } : {}) }] : [];
  });

  const ends = (score: 0 | 1) => {
    const by = new Map<string, number>();
    for (const x of rows) {
      if (x.score !== score) continue;
      const t = x.g.termination ?? '';
      const k = /checkmate/i.test(t) ? 'Checkmate' : /resign/i.test(t) ? 'Resignation' : /time/i.test(t) ? 'On time' : /abandon/i.test(t) ? 'Abandoned' : 'Other';
      by.set(k, (by.get(k) ?? 0) + 1);
    }
    return [...by].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
  };
  const motifs = (of: (s: GameSummary) => Partial<Record<MotifKind, number>> | undefined) => {
    const by = new Map<string, number>();
    for (const x of rows) for (const [k, n] of Object.entries((x.s && of(x.s)) ?? {})) if (MOTIF[k as MotifKind]) by.set(MOTIF[k as MotifKind]!, (by.get(MOTIF[k as MotifKind]!) ?? 0) + n);
    return [...by].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count).slice(0, 6);
  };
  const counts: CountGroup[] = [
    { id: 'wins', title: 'How you win', rows: ends(1) },
    { id: 'losses', title: 'How you lose', rows: ends(0) },
    { id: 'found', title: 'Tactics you found', rows: motifs((s) => s.foundMotifs?.[s.myColor!]) },
    { id: 'missed', title: 'Tactics you missed', rows: motifs((s) => s.missedMotifs[s.myColor!]) },
    { id: 'allowed', title: 'Tactics you allowed', rows: motifs((s) => s.allowedMotifs[s.myColor!]) },
  ].filter((c) => c.rows.length);
  return { games: rows.length, reviewed: rows.filter((x) => x.s).length, groups, counts };
}
