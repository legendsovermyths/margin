import type { Game } from '@margin/core/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import { SLOTS, activeMs, dayAttempts, dayKey, easing, nextSlot, paceOf, progressOf, recapOf, todayLines, weekMarks, type Recap } from '@margin/core/trainer/daily';
import { weeklyFocus } from '@margin/core/trainer/focus';
import { rankOwnPuzzles } from '@margin/core/trainer/ownPuzzles';
import type { DailySlot, Puzzle } from '@margin/core/trainer/puzzles';
import type { PuzzleAttemptRow } from '../db/rows';
import { MIN_QUIET, type Pick, type PuzzleSource } from './source';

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

interface Snapshot {
  now: number;
  day: string;
  attempts: PuzzleAttemptRow[];
  today: PuzzleAttemptRow[];
  focus: string;
  own: Puzzle[];
  quiet: number;
  due: Puzzle[];
  games: Game[];
  summaries: GameSummary[];
}

/** One app's daily session: what is on today, and which puzzle comes next. */
export class Daily {
  constructor(
    private readonly source: PuzzleSource,
    private readonly clock: () => number = Date.now,
  ) {}

  private async snapshot(): Promise<Snapshot> {
    const now = this.clock();
    const day = dayKey(now);
    const [attempts, reviews, games, summaries] = await this.source.everything();
    const focus = weeklyFocus(summaries, attempts, now);
    const today = dayAttempts(attempts, day);
    const mine = await this.source.fromGames(games);
    const own = rankOwnPuzzles(mine.own, attempts, { now, focus, today: day });
    const latest = new Map(attempts.map((a) => [a.puzzleId, a.puzzle]));
    const tried = new Set(today.map((a) => a.puzzleId));
    const due = reviews
      .filter((r) => r.dueAt <= now && !tried.has(r.puzzleId))
      .sort((a, b) => a.dueAt - b.dueAt)
      .flatMap((r) => latest.get(r.puzzleId) ?? []);
    return { now, day, attempts, today, focus, own, quiet: mine.quiet.length, due, games, summaries };
  }

  private slot(s: Snapshot, short: boolean): DailySlot | 'done' {
    return nextSlot({ day: s.today, elapsedMs: activeMs(s.today, s.now), pace: paceOf(s.attempts), short, games: s.own.length, reviews: s.due.length, quiet: s.quiet >= MIN_QUIET });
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
  async next(o: { short: boolean; stretch?: boolean }): Promise<Pick | null> {
    const s = await this.snapshot();
    const slot = o.stretch ? 'stretch' : this.slot(s, o.short);
    if (slot === 'done') return null;
    const pick = await this.pick(s, slot);
    return pick && { puzzle: pick.puzzle, opts: { ...pick.opts, daily: { day: s.day, slot, focus: s.focus, ...(o.short ? { short: true } : {}) } } };
  }

  private async pick(s: Snapshot, slot: DailySlot): Promise<Pick | null> {
    if (slot === 'game' && s.own[0]) return this.source.mistake(s.own[0]);
    if (slot === 'review' && s.due[0]) return { puzzle: s.due[0], opts: { source: 'review', rated: false } };
    const level = (await this.source.level(s.games, s.now)) - easing(s.today);
    if (slot === 'judge') return this.source.judge(level, s.games, s.attempts, s.now);
    if (slot === 'defend') return this.source.defend(level, s.games, s.attempts, s.now);
    // Every third focus puzzle is something else, so the focus still has to be recognised.
    const mixed = slot === 'focus' && s.today.filter((a) => a.daily!.slot === 'focus').length % 3 === 2;
    return this.source.fromSet(level, SLOTS[slot].success, slot === 'focus' && !mixed ? [s.focus] : [], s.attempts);
  }
}
