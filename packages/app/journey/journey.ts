import { FOCUS_THEME, focusChoices, focusTitle, progressOf, startFocus, type FocusChoice, type FocusId, type KeptFocus, type Progress } from '@margin/core/coach/focus';
import { weekOf, type Week } from '@margin/core/coach/week';
import { freshMilestone, milestones, standing, type Milestone } from '@margin/core/journey/milestones';
import { formLine, overviewOf, type Overview } from '@margin/core/journey/overview';
import { hasAll, mainClass, ratedGames, type ChesscomStats, type RatedGame } from '@margin/core/journey/ratings';
import type { GameSummary } from '@margin/core/pipeline/passes';
import { rangeOf, WON } from '@margin/core/play/play';
import { statsOf, type StatFilter, type Stats } from '@margin/core/play/stats';
import { styleOf, type Style } from '@margin/core/play/traits';
import type { Kept } from '@margin/core/sync/records';
import { dayKey, type DayPlan } from '@margin/core/trainer/daily';
import { focusName } from '@margin/core/trainer/focus';
import type { Game, TimeClass } from '@margin/core/types';

/** The last milestone you were shown. */
export interface Seen {
  upTo: number;
}

export const CHESSCOM_STATS = 'chesscom.stats';

const DAY = 86_400_000;
let asked = 0;

/** Ask chess.com again when its figures are missing or a day old, at most once an hour. */
export function refreshStats(have: ChesscomStats | undefined, fetch: () => Promise<void> | undefined, now = Date.now()): void {
  if ((have && now - have.at < DAY) || now - asked < DAY / 24) return;
  asked = now;
  void fetch()?.catch(() => undefined);
}

export interface JourneyInput {
  games: readonly Game[];
  summaries: readonly GameSummary[];
  chesscom?: ChesscomStats;
  seen?: Kept<Seen>;
  focus?: Kept<KeptFocus | null>;
  now: number;
}

/** Everything about you across your games, for the You screens of both apps. */
export interface Journey {
  /** Speeds you have rated games in, the one you play most first. */
  classes: TimeClass[];
  main?: TimeClass;
  rated: RatedGame[];
  all: Milestone[];
  /** Records that stand, streaks and firsts, newest first. */
  milestones: Milestone[];
  fresh?: Milestone;
  week?: Week;
  focus?: { kept: KeptFocus; title: string; progress: Progress };
  /** What could be worked on, costliest first. */
  choices: FocusChoice[];
  /** Your games, and how many of them are reviewed. */
  games: number;
  reviewed: number;
  /** All your rated chess.com games are here, by its own count. */
  whole: boolean;
}

export function journeyOf(i: JourneyInput): Journey {
  const own = i.games.filter((g) => g.myColor);
  const rated = ratedGames(own);
  const all = milestones(rated, own, i.summaries, i.chesscom);
  const main = mainClass(rated, i.now);
  const count = (c: TimeClass) => rated.filter((g) => g.timeClass === c).length;
  const classes = [...new Set(rated.map((g) => g.timeClass))].sort((a, b) => Number(b === main) - Number(a === main) || count(b) - count(a));
  const fresh = freshMilestone(all, i.seen?.value.upTo, i.now);
  const week = weekOf({ games: own, rated, summaries: i.summaries, milestones: all, now: i.now });
  const kept = i.focus?.value;
  return {
    classes,
    ...(main ? { main } : {}),
    rated,
    all,
    milestones: standing(all),
    ...(fresh ? { fresh } : {}),
    ...(week ? { week } : {}),
    ...(kept ? { focus: { kept, title: focusTitle(kept.id), progress: progressOf(kept, i.summaries) } } : {}),
    choices: focusChoices(i.summaries),
    games: own.length,
    reviewed: i.summaries.filter((s) => s.myColor).length,
    whole: hasAll(rated, i.chesscom),
  };
}

/** One speed at a glance, with a line on how it is going. */
export function speedOf(j: Journey, timeClass: TimeClass, summaries: readonly GameSummary[], now: number, chesscom?: ChesscomStats): { overview: Overview; line?: string } | undefined {
  const overview = overviewOf(j.rated, timeClass, now, chesscom);
  if (!overview) return undefined;
  const reviews = new Map(summaries.map((s) => [s.gameId, s]));
  const losses = overview.run < 0 ? j.rated.filter((g) => g.timeClass === timeClass).slice(overview.run) : [];
  const thrown = losses.filter((g) => {
    const p = reviews.get(g.gameId)?.play;
    return p && rangeOf(p, g.color).high >= WON;
  }).length;
  const line = formLine(overview, thrown);
  return { overview, ...(line ? { line } : {}) };
}

/** A side's whole clock for a game of 40 moves, which paces are compared by. */
const clockOf = (g: Game | undefined) => (g && g.timeControl.baseSec && !g.timeControl.dailySec ? 1000 * (g.timeControl.baseSec + 40 * g.timeControl.incSec) : undefined);

export function howYouPlay(games: readonly Game[], summaries: readonly GameSummary[], timeClass: TimeClass): Style | undefined {
  const by = new Map(games.map((g) => [g.id, g]));
  return styleOf(games, summaries, timeClass, (id) => clockOf(by.get(id)));
}

export function yourStats(games: readonly Game[], summaries: readonly GameSummary[], now: number, filter: StatFilter): Stats {
  const own = games.filter((g) => g.myColor);
  return statsOf({ games: own, rated: ratedGames(own), summaries, now }, filter);
}

export interface GameNews {
  /** "+8, now 634" */
  rating?: string;
  /** What this game was, besides a game: "Your highest rapid rating yet." */
  line?: string;
}

/** What one game did for you, out of all of them. */
export function gameNews(game: Pick<Game, 'id' | 'myColor'>, games: readonly Game[], summaries: readonly GameSummary[], chesscom?: ChesscomStats): GameNews {
  if (!game.myColor) return {};
  const own = games.filter((g) => g.myColor);
  const rated = ratedGames(own);
  return newsOf({ rated, all: milestones(rated, own, summaries, chesscom) }, game.id);
}

/** What one game did for you: the rating it brought or cost, and the weightiest milestone it was. */
export function newsOf(j: Pick<Journey, 'rated' | 'all'>, gameId: string): GameNews {
  const r = j.rated.find((g) => g.gameId === gameId);
  const m = j.all.filter((x) => x.gameId === gameId).sort((a, b) => b.weight - a.weight)[0];
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  return {
    ...(r ? { rating: r.change === undefined ? `Now ${r.rating}` : `${r.change > 0 ? '+' : r.change < 0 ? '−' : '±'}${Math.abs(r.change)}, now ${r.rating}` } : {}),
    ...(m ? { line: `${cap(m.short)}.` } : {}),
  };
}

export const newFocus = (c: FocusChoice, now: number): KeptFocus => startFocus(c, now);

/** How the daily puzzles follow what you are working on. A list you have started stays as it is until tomorrow. */
export function puzzlesLine(id: FocusId, today: Kept<DayPlan> | undefined, now: number): string | undefined {
  const theme = focusTheme(id);
  if (!theme) return undefined;
  const plan = today?.value;
  const late = plan?.started && plan.day === dayKey(now) && plan.focus !== theme;
  return late ? `From tomorrow, your daily puzzles include more ${focusName(theme)}.` : `Your daily puzzles include more ${focusName(theme)}.`;
}

/** The puzzle theme that trains what you are working on. */
export const focusTheme = (id: FocusId | undefined): string | undefined => (id ? FOCUS_THEME[id] : undefined);
