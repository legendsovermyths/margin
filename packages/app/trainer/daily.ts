import type { Game } from '@margin/core/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import type { Rating } from '@margin/core/trainer/glicko2';
import { activeMs, dayAttempts, dayKey, easing, nextSlot, paceOf, progressOf, recapOf, todayLines, weekMarks, SLOTS, type Recap } from '@margin/core/trainer/daily';
import { weeklyFocus } from '@margin/core/trainer/focus';
import { rangeFor, recentGameRating, trainingLevel } from '@margin/core/trainer/level';
import { ownPuzzlesFromGame, rankOwnPuzzles } from '@margin/core/trainer/ownPuzzles';
import type { DailySlot, Puzzle } from '@margin/core/trainer/puzzles';
import type { PuzzleAttemptRow, PuzzleReviewRow } from '../db/rows';
import type { PuzzleQuery } from '../puzzles/types';
import type { StartOptions } from './session';

/** What the daily session reads; each app supplies its own database and puzzle bank. */
export interface DailyDeps {
  attempts(): Promise<PuzzleAttemptRow[]>;
  reviews(): Promise<PuzzleReviewRow[]>;
  games(): Promise<Game[]>;
  summaries(): Promise<GameSummary[]>;
  review(gameId: string): Promise<{ plies: Parameters<typeof ownPuzzlesFromGame>[1]; annotations: Parameters<typeof ownPuzzlesFromGame>[2] }>;
  rating(): Promise<Rating>;
  nextPuzzle(q: PuzzleQuery): Promise<Puzzle | null>;
  /** Lengthen a puzzle from your games with the engine. */
  extend(p: Puzzle): Promise<Puzzle>;
}

/** Everything the Today card, the session and the recap show. */
export interface Today {
  day: string;
  focus: string;
  /** What the session holds. */
  lines: string[];
  shortLines: string[];
  week: { day: string; done: boolean; today: boolean }[];
  /** Puzzles done today; more than none means the session can be continued or is over. */
  done: number;
  short: boolean;
  finished: boolean;
  /** The harder puzzle at the end is still open. */
  stretch: boolean;
  /** 0–1 through the session. */
  progress: number;
  recap?: Recap;
}

export interface DailyPick {
  puzzle: Puzzle;
  opts: StartOptions;
}

/** Your own puzzles come from this many of your latest reviewed games. */
const OWN_GAMES = 30;

/** Puzzles from the set that were tried lately, newest first, so they aren't served again. Your own positions have ids the set doesn't know. */
export function recentBankIds(attempts: readonly PuzzleAttemptRow[], limit = 3000): string[] {
  return [...attempts]
    .sort((a, b) => b.at - a.at)
    .map((a) => a.puzzleId)
    .filter((id) => !id.startsWith('g:'))
    .slice(0, limit);
}

interface Snapshot {
  now: number;
  day: string;
  attempts: PuzzleAttemptRow[];
  today: PuzzleAttemptRow[];
  focus: string;
  own: Puzzle[];
  due: Puzzle[];
  games: Game[];
  summaries: GameSummary[];
}

/** One app's daily session: what is on today, and which puzzle comes next. */
export class Daily {
  /** Own-game puzzles by game and analysis time: reading a review is the slow part. */
  private own = new Map<string, Puzzle[]>();

  constructor(
    private readonly deps: DailyDeps,
    private readonly clock: () => number = Date.now,
  ) {}

  private async snapshot(): Promise<Snapshot> {
    const now = this.clock();
    const day = dayKey(now);
    const [attempts, reviews, games, summaries] = await Promise.all([this.deps.attempts(), this.deps.reviews(), this.deps.games(), this.deps.summaries()]);
    const focus = weeklyFocus(summaries, attempts, now);
    const today = dayAttempts(attempts, day);
    const own = rankOwnPuzzles(await this.ownPuzzles(games), attempts, { now, focus, today: day });
    const latest = new Map(attempts.map((a) => [a.puzzleId, a.puzzle]));
    const tried = new Set(today.map((a) => a.puzzleId));
    const due = reviews
      .filter((r) => r.dueAt <= now && !tried.has(r.puzzleId))
      .sort((a, b) => a.dueAt - b.dueAt)
      .flatMap((r) => latest.get(r.puzzleId) ?? []);
    return { now, day, attempts, today, focus, own, due, games, summaries };
  }

  private async ownPuzzles(games: readonly Game[]): Promise<Puzzle[]> {
    const recent = games
      .filter((g) => g.analysedAt && g.myColor)
      .sort((a, b) => b.playedAt - a.playedAt)
      .slice(0, OWN_GAMES);
    const out: Puzzle[] = [];
    for (const g of recent) {
      const key = `${g.id}@${g.analysedAt}`;
      let puzzles = this.own.get(key);
      if (!puzzles) {
        const { plies, annotations } = await this.deps.review(g.id);
        puzzles = ownPuzzlesFromGame(g, plies, annotations);
        this.own.set(key, puzzles);
      }
      out.push(...puzzles);
    }
    return out;
  }

  private slot(s: Snapshot, short: boolean): DailySlot | 'done' {
    return nextSlot({ day: s.today, elapsedMs: activeMs(s.today, s.now), pace: paceOf(s.attempts), short, games: s.own.length, reviews: s.due.length });
  }

  async today(): Promise<Today> {
    const s = await this.snapshot();
    const short = s.today[s.today.length - 1]?.daily?.short ?? false;
    const finished = s.today.length > 0 && this.slot(s, short) === 'done';
    const supply = { games: s.own.length, reviews: s.due.length, focus: s.focus, reviewed: s.games.some((g) => g.analysedAt && g.myColor) };
    return {
      day: s.day,
      focus: s.focus,
      lines: todayLines(supply),
      shortLines: todayLines({ ...supply, short: true }),
      week: weekMarks(s.attempts, s.now),
      done: s.today.length,
      short,
      finished,
      stretch: finished && !s.today.some((a) => a.daily!.slot === 'stretch'),
      progress: finished ? 1 : progressOf(s.today, activeMs(s.today, s.now), short),
      recap: finished ? recapOf(s.attempts, s.summaries, s.day) : undefined,
    };
  }

  /** The next puzzle, or null once the session is over. `stretch` asks for the harder one at the end. */
  async next(o: { short: boolean; stretch?: boolean }): Promise<DailyPick | null> {
    const s = await this.snapshot();
    const slot = o.stretch ? 'stretch' : this.slot(s, o.short);
    if (slot === 'done') return null;
    const pick = (puzzle: Puzzle, as: DailySlot, source: StartOptions['source']): DailyPick => ({
      puzzle,
      opts: { source, rated: source === 'bank', daily: { day: s.day, slot: as, focus: s.focus, ...(o.short ? { short: true } : {}) } },
    });
    if (slot === 'game' && s.own[0]) return pick(await this.deps.extend(s.own[0]), slot, 'games');
    if (slot === 'review' && s.due[0]) return pick(s.due[0], slot, 'review');

    const level = trainingLevel(await this.deps.rating(), recentGameRating(s.games, s.now)) - easing(s.today);
    // Every third focus puzzle is something else, so the focus still has to be recognised.
    const mixed = slot === 'focus' && s.today.filter((a) => a.daily!.slot === 'focus').length % 3 === 2;
    const themes = slot === 'focus' && !mixed ? [s.focus] : [];
    const puzzle = await this.fromBank(level, SLOTS[slot].success, themes, s.attempts);
    return puzzle && pick(puzzle, slot, 'bank');
  }

  /** A fresh puzzle at the wanted difficulty; the range widens, then the theme goes, when there is none. */
  private async fromBank(level: number, success: number, themes: string[], attempts: readonly PuzzleAttemptRow[]): Promise<Puzzle | null> {
    const exclude = recentBankIds(attempts);
    const seen = new Set(exclude);
    let any: Puzzle | null = null;
    for (const t of themes.length ? [themes, []] : [[]])
      for (const width of [60, 150, 400]) {
        const [minRating, maxRating] = rangeFor(level, success, width);
        const p = await this.deps.nextPuzzle({ themes: t, minRating, maxRating, exclude });
        // The bank repeats a puzzle only when every match has been seen.
        if (p && !seen.has(p.id)) return p;
        any ??= p;
      }
    return any;
  }
}
