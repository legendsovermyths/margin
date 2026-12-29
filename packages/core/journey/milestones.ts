import type { GameSummary } from '../pipeline/passes/summary';
import { openingFamily } from '../patterns/patterns';
import { LOST, rangeOf } from '../play/play';
import type { TimeClass } from '../types';
import { hasAll, scoreOf, type ChesscomStats, type OwnGame, type RatedGame } from './ratings';

/**
 * Things worth a word, each of which really happened in one game: a new
 * highest rating, a hundred passed, a long winning streak. They are read from
 * the games every time, so every device finds the same ones.
 */
export type MilestoneKind = 'peak' | 'hundred' | 'streak' | 'best-win' | 'comeback' | 'accuracy' | 'games' | 'opening';

export interface Milestone {
  id: string;
  kind: MilestoneKind;
  gameId: string;
  at: number;
  timeClass?: TimeClass;
  /** "634" or "8 wins in a row". */
  title: string;
  text: string;
  /** For the line in the game's own summary: "your highest rapid rating yet". */
  short: string;
  /** Of two on one day, the weightier is told. */
  weight: number;
}

/** The rating is still finding its level for this many games. */
export const SETTLING = 10;
const STREAK = 5;
/** Reviewed games before one can be your most accurate, and the moves it needs. */
const ENOUGH_REVIEWED = 10;
const FULL_GAME = 40;
const ROUND = [25, 50, 100, 250, 500, 1000, 2000, 3000, 5000, 10_000];
const DAY = 86_400_000;

export const CLASS_NAME: Record<TimeClass, string> = { bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', daily: 'daily', unknown: '' };

const days = (from: number, to: number) => Math.round((new Date(to).setHours(0, 0, 0, 0) - new Date(from).setHours(0, 0, 0, 0)) / DAY);
const since = (n: number) => (n <= 0 ? 'the same day' : n === 1 ? 'in a day' : n < 60 ? `in ${n} days` : `in ${Math.round(n / 30)} months`);

/**
 * A first or a best is only claimed when nothing missing could take it away:
 * all your games are here by chess.com's count, or its own best says so.
 */
export function milestones(rated: readonly RatedGame[], games: readonly OwnGame[], summaries: readonly GameSummary[], chesscom?: ChesscomStats): Milestone[] {
  const out: Milestone[] = [];
  const add = (m: Omit<Milestone, 'id'>, key: string) => out.push({ ...m, id: `${m.kind}:${key}` });

  const byClass = new Map<TimeClass, RatedGame[]>();
  for (const g of rated) byClass.set(g.timeClass, [...(byClass.get(g.timeClass) ?? []), g]);
  for (const [tc, list] of byClass) {
    const name = CLASS_NAME[tc];
    const settled = list.slice(SETTLING);
    const whole = hasAll(rated, chesscom, tc);
    const record = chesscom?.best?.[tc]?.rating;
    let peak = Math.max(...list.slice(0, SETTLING).map((g) => g.rating));
    // Where the climb began: the lowest point so far.
    let low = list.reduce((a, g) => (g.rating < a.rating ? g : a), list[0]!);
    let best = 0;
    for (const g of list.slice(0, SETTLING)) if (g.score === 1 && g.theirs) best = Math.max(best, g.theirs);
    const hundreds = new Set<number>();
    for (const g of settled) {
      if (g.rating > peak) {
        const from = low.at < g.at ? low : list[0]!;
        const h = Math.floor(g.rating / 100) * 100;
        const passed = whole && h > 0 && peak < h && !hundreds.has(h);
        const climb = g.rating - from.rating;
        const up = climb >= 20 ? `, up from ${from.rating} ${since(days(from.at, g.at))}` : '';
        if (passed) {
          hundreds.add(h);
          add({ kind: 'hundred', gameId: g.gameId, at: g.at, timeClass: tc, title: `Past ${h}`, text: `${g.rating} in ${name}: the first time you’ve been over ${h}${up}.`, short: `the first time you’ve been over ${h} in ${name}`, weight: 10 }, `${tc}:${h}`);
        } else if (whole || (record !== undefined && g.rating >= record)) add({ kind: 'peak', gameId: g.gameId, at: g.at, timeClass: tc, title: String(g.rating), text: `Your highest ${name} rating yet${up}.`, short: `your highest ${name} rating yet`, weight: 8 }, `${tc}:${g.rating}`);
        peak = g.rating;
      }
      if (g.rating < low.rating) low = g;
      if (g.score === 1 && g.theirs && g.theirs > best) {
        // A few points more than last time is no news.
        if (whole && best && g.theirs >= best + 10) add({ kind: 'best-win', gameId: g.gameId, at: g.at, timeClass: tc, title: `Beat a ${g.theirs}`, text: `${g.opponent}, rated ${g.theirs}, is the strongest player you’ve beaten in ${name}.`, short: `your win over the strongest player yet, rated ${g.theirs}`, weight: 5 }, `${tc}:${g.gameId}`);
        best = g.theirs;
      }
    }
    let run = 0;
    let longest = STREAK - 1;
    list.forEach((g, i) => {
      run = g.score === 1 ? run + 1 : 0;
      // Told once it is over or still running at the end, at its full length.
      const over = list[i + 1]?.score !== 1;
      if (run > longest && over) {
        const first = longest < STREAK;
        longest = run;
        add({ kind: 'streak', gameId: g.gameId, at: g.at, timeClass: tc, title: `${run} wins in a row`, text: whole ? `${first ? `Your first long winning streak in ${name}` : `Your longest winning streak in ${name} yet`}.` : `You won ${run} ${name} games one after another.`, short: `${run} wins in a row`, weight: 6 + Math.min(2, run / 10) }, `${tc}:${g.gameId}`);
      }
    });
  }

  const own = games.filter((g) => g.myColor && g.result !== '*' && g.playedAt).sort((a, b) => a.playedAt - b.playedAt || a.id.localeCompare(b.id));
  const allHere = hasAll(rated, chesscom);
  for (const n of ROUND) {
    const g = own[n - 1];
    if (g && allHere) add({ kind: 'games', gameId: g.id, at: g.playedAt, title: `${n.toLocaleString('en')} games`, text: `You’ve played ${n.toLocaleString('en')} games${own[0] ? `, since ${new Date(own[0].playedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}.`, short: `your ${ordinal(n)} game`, weight: n >= 100 ? 7 : 3 }, String(n));
  }

  const reviewed = new Map(summaries.map((s) => [s.gameId, s]));
  let deepest = LOST + 1;
  let sharpest = 0;
  let seen = 0;
  /** Every game so far is here and reviewed. */
  let complete = allHere;
  const tried = new Map<string, { games: number; won: boolean }>();
  for (const g of own) {
    const s = reviewed.get(g.id);
    if (!s) {
      complete = false;
      continue;
    }
    const me = g.myColor!;
    const won = scoreOf(g) === 1;
    const acc = s.accuracy[me];
    if (acc !== undefined && s.plyCount >= FULL_GAME) {
      if (acc > sharpest && seen >= ENOUGH_REVIEWED) add({ kind: 'accuracy', gameId: g.id, at: g.playedAt, title: `${acc.toFixed(1)} accuracy`, text: complete ? 'Your most accurate full game yet.' : 'The most accurate full game you’ve reviewed.', short: complete ? 'your most accurate full game yet' : 'the most accurate full game you’ve reviewed', weight: 5 }, g.id);
      sharpest = Math.max(sharpest, acc);
      seen++;
    }
    if (won && s.play) {
      const { low } = rangeOf(s.play, me);
      if (low < deepest && seen >= SETTLING) add({ kind: 'comeback', gameId: g.id, at: g.playedAt, title: complete ? 'Your biggest comeback' : 'A big comeback', text: `You won after your chances had dropped to ${low < 1 ? 'almost nothing' : `${low}%`}.`, short: complete ? 'your biggest comeback yet' : 'the biggest comeback you’ve reviewed', weight: 6 }, g.id);
      deepest = Math.min(deepest, low);
    }
    if (s.opening) {
      const key = `${me}:${openingFamily(s.opening)}`;
      const t = tried.get(key) ?? { games: 0, won: false };
      if (complete && won && !t.won && t.games >= 2) add({ kind: 'opening', gameId: g.id, at: g.playedAt, title: `First ${openingFamily(s.opening)} win`, text: `Your first win in it as ${me === 'w' ? 'White' : 'Black'}, after ${t.games} tries.`, short: `your first win in the ${openingFamily(s.opening)} as ${me === 'w' ? 'White' : 'Black'}`, weight: 4 }, key);
      tried.set(key, { games: t.games + 1, won: t.won || won });
    }
  }
  return out.sort((a, b) => b.at - a.at || b.weight - a.weight || a.id.localeCompare(b.id));
}

const ordinal = (n: number) => `${n.toLocaleString('en')}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/** Milestones older than this are history, not news. */
const NEWS = 7 * DAY;

/** The one to greet you with: the weightiest since you last looked, and only fresh ones. A day's age costs as much as a point of weight. */
export function freshMilestone(all: readonly Milestone[], seenAt: number | undefined, now: number): Milestone | undefined {
  return all.filter((m) => m.at > (seenAt ?? 0) && m.at <= now && now - m.at < NEWS)
    .sort((a, b) => b.weight + b.at / DAY - (a.weight + a.at / DAY))[0];
}

/** For a list of them: a record that has since been beaten makes way for the one that beat it. */
export function standing(all: readonly Milestone[]): Milestone[] {
  const seen = new Set<string>();
  // Newest first, so the first of each kind of record is the one that stands.
  return [...all].sort((a, b) => b.at - a.at || b.weight - a.weight).filter((m) => {
    if (!['peak', 'best-win', 'comeback', 'accuracy'].includes(m.kind)) return true;
    const key = `${m.kind}:${m.timeClass ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
