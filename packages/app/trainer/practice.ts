import { rushRating } from '@margin/core/trainer/rush';
import { currentSet, type PuzzleSet } from '@margin/core/trainer/sets';
import { LEVELS, matchRange, themeLabel, type Place, type RushTag, type SetTag } from '@margin/core/trainer/puzzles';
import { rankOwnPuzzles } from '@margin/core/trainer/ownPuzzles';
import type { PuzzleAttemptRow } from '../db/rows';
import { RESUME_MS } from './daily';
import { MIN_QUIET, recentBankIds, type Pick, type PuzzleSource } from './source';

/** What to practise. Each is the same board with a different source of puzzles. */
export type PracticeMode = 'bank' | 'games' | 'judge' | 'defence' | 'rush' | 'set' | 'review';

export const MODES: { id: PracticeMode; label: string; about: string }[] = [
  { id: 'bank', label: 'Puzzles', about: 'Pick a level and themes' },
  { id: 'games', label: 'My mistakes', about: 'Positions you got wrong' },
  { id: 'judge', label: 'Your move', about: 'Is there a tactic? You decide' },
  { id: 'defence', label: 'Defence', about: 'See the threat, find the move that holds' },
  { id: 'rush', label: 'Rush', about: 'Quick puzzles that get harder' },
  { id: 'set', label: 'Repeat a set', about: 'The same puzzles until they’re fast' },
  { id: 'review', label: 'Missed', about: 'Puzzles due again' },
];

export const isMode = (v: unknown): v is PracticeMode => MODES.some((m) => m.id === v);

/** Shown before starting. */
export const LEAD: Record<PracticeMode, string> = {
  bank: 'Puzzles from the Lichess set at the level you chose.',
  games: 'Positions from your reviewed games where one move was clearly best.',
  judge: 'As in a real game, nobody tells you if there is a tactic. Sometimes a good, quiet move is the answer.',
  defence: 'See what your own mistakes allowed, from the other side, and find the one move that holds.',
  rush: 'Each puzzle is a little harder. Three misses and it’s over.',
  set: 'Solve a set, then the same puzzles again, faster each round, until the patterns are automatic.',
  review: 'Missed puzzles come back after 1, 3, 7, 14 and 30 days. Solve one cleanly and it waits longer; miss it and it starts again.',
};

export const EMPTY: Record<PracticeMode, string> = {
  bank: 'No puzzles match these filters.',
  games: 'Nothing here yet. Review some games with your chess.com username set, and positions where you missed a clear best move will appear.',
  judge: 'Review a few of your games first: this mixes in quiet positions from them.',
  defence: 'No puzzles found.',
  rush: 'No puzzles match this theme.',
  set: 'No puzzles match these filters.',
  review: 'No missed puzzles are due. Come back later, or practise something else.',
};

/** The choices Practice needs, from each app's saved configuration. */
export interface PracticeConfig {
  level: string;
  custom: [number, number];
  themes: string[];
  rated: boolean;
}

export function rangeOf(cfg: Omit<PracticeConfig, 'rated' | 'themes'>, rating: number | undefined): [number, number] {
  if (cfg.level === 'custom') return cfg.custom;
  return LEVELS.find((l) => l.id === cfg.level)?.range ?? matchRange(rating ?? 1500);
}

/** "Match my rating · fork, pin" */
export const levelSummary = (cfg: PracticeConfig): string =>
  `${cfg.level === 'match' ? 'My level' : cfg.level === 'custom' ? `${cfg.custom[0]}–${cfg.custom[1]}` : (LEVELS.find((l) => l.id === cfg.level)?.label ?? '')} · ${cfg.themes.length ? cfg.themes.map(themeLabel).join(', ').toLowerCase() : 'any theme'}`;

/** A set's rounds so far, one line each. */
export const roundLines = (set: PuzzleSet): string[] =>
  set.rounds.map((r) => (r.done < set.size ? `Round ${r.round}: ${r.done} of ${set.size} done` : `Round ${r.round}: ${r.solved} of ${set.size} solved in ${Math.max(1, Math.round(r.ms / 60_000))} min`));

/** What a finished rush comes to. */
export function rushLine(solved: number, best: number | undefined): string {
  if (best === undefined) return solved ? 'Your first score to beat.' : 'Try again when you’re ready.';
  return solved > best ? `Your best yet, up from ${best}.` : solved === best ? 'Level with your best.' : `Your best is ${best}.`;
}

/** The puzzle open in Practice, as kept and synced. */
interface OpenPractice {
  /** The choices it came from: with others, it isn't what was asked for. */
  choice: string;
  pick: Pick;
  place: Place;
  since: number;
}

const KEY = 'tactics.practice';
const choiceOf = (mode: PracticeMode, cfg: PracticeConfig): string => JSON.stringify(mode === 'bank' ? [mode, cfg.level, cfg.level === 'custom' ? cfg.custom : [], cfg.themes, cfg.rated] : [mode]);

export class Practice {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly source: PuzzleSource,
    private readonly clock: () => number = Date.now,
  ) {}

  /**
   * The puzzle you left, or the next one, for any mode but a rush, which keeps
   * its own score and clock.
   */
  async next(mode: Exclude<PracticeMode, 'rush'>, cfg: PracticeConfig, set?: Parameters<Practice['fresh']>[2]): Promise<Pick | null> {
    const left = await this.left(mode, cfg);
    if (left && !set?.start) return left;
    const pick = await this.fresh(mode, cfg, set);
    return pick && this.kept(pick, choiceOf(mode, cfg));
  }

  /** The puzzle you were solving a moment ago, to go straight back to. */
  resume(mode: PracticeMode, cfg: PracticeConfig): Promise<Pick | null> {
    return this.left(mode, cfg, RESUME_MS);
  }

  private async left(mode: PracticeMode, cfg: PracticeConfig, within = Infinity): Promise<Pick | null> {
    await this.queue;
    const kept = await this.source.deps.load<OpenPractice | null>(KEY);
    const open = kept?.value;
    if (!open || open.choice !== choiceOf(mode, cfg) || this.clock() - kept.at > within) return null;
    const attempts: PuzzleAttemptRow[] = await this.source.deps.attempts();
    if (!open.place.failed && attempts.some((a) => a.puzzleId === open.place.puzzleId && a.at >= open.since)) return null;
    // Another set may have been started since.
    const set = open.pick.opts.set && currentSet(attempts);
    if (set && set.id !== open.pick.opts.set!.id) return null;
    return this.kept({ puzzle: open.pick.puzzle, opts: { ...open.pick.opts, at: open.place } }, open.choice, open.since);
  }

  /** Remember the puzzle for as long as it is being solved. */
  private kept({ puzzle, opts }: Pick, choice: string, since = this.clock()): Pick {
    const { at: _at, keep: _keep, ...plain } = opts;
    const keep = (place: Place | null) => {
      const value: OpenPractice | null = place && { choice, pick: { puzzle, opts: plain }, place, since };
      this.queue = this.queue.then(() => this.source.deps.save(KEY, value, this.clock())).catch(() => {});
    };
    return { puzzle, opts: { ...opts, keep } };
  }

  private async fresh(mode: Exclude<PracticeMode, 'rush'>, cfg: PracticeConfig, set?: { start?: SetTag; /** The round being played: null once it is over, so it can be looked at before the next. */ playing?: SetTag }): Promise<Pick | null> {
    const now = this.clock();
    const [attempts, reviews, games] = await this.source.everything();
    switch (mode) {
      case 'bank':
        return this.fromBank(cfg, recentBankIds(attempts), { rated: cfg.rated });
      case 'games': {
        const { own } = await this.source.fromGames(games, Infinity);
        // Once every position has been tried lately, any of them again.
        const p = rankOwnPuzzles(own, attempts, { now, today: '' })[0] ?? own[Math.floor(Math.random() * own.length)];
        return p ? this.source.mistake(p) : null;
      }
      case 'judge':
        if ((await this.source.fromGames(games)).quiet.length < MIN_QUIET) return null;
        return this.source.judge(await this.source.level(games, now), games, attempts, now);
      case 'defence':
        return this.source.defend(await this.source.level(games, now), games, attempts, now);
      case 'review': {
        const due = reviews.filter((r) => r.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt)[0];
        const last = due && attempts.filter((a) => a.puzzleId === due.puzzleId).pop();
        return last ? { puzzle: last.puzzle, opts: { source: 'review', rated: false } } : null;
      }
      case 'set': {
        const current = set?.start ? undefined : currentSet(attempts);
        const tag = set?.start ?? current?.next.tag;
        if (!tag || (set?.playing && set.playing.round !== tag.round)) return null;
        const opts = { rated: false, mode: 'set' as const, set: tag };
        if (current?.next.puzzle) return { puzzle: current.next.puzzle, opts: { ...opts, source: 'bank' } };
        return this.fromBank(cfg, recentBankIds(attempts), opts);
      }
    }
  }

  /** A puzzle for a rush: `solved` so far sets how hard it is. */
  async rush(tag: RushTag, solved: number, level: number, exclude: string[]): Promise<Pick | null> {
    const at = rushRating(level, solved);
    for (const width of [60, 200, 4000]) {
      const p = await this.source.deps.nextPuzzle({ themes: tag.theme ? [tag.theme] : [], minRating: Math.max(0, at - width), maxRating: Math.min(4000, at + width), exclude });
      if (p) return { puzzle: p, opts: { source: 'bank', rated: false, mode: 'rush', rush: tag } };
    }
    return null;
  }

  /** What a rush needs once, at its start. */
  async rushSetup(): Promise<{ level: number; exclude: string[] }> {
    const [attempts, , games] = await this.source.everything();
    return { level: await this.source.level(games, this.clock()), exclude: recentBankIds(attempts) };
  }

  private async fromBank(cfg: PracticeConfig, exclude: string[], opts: Omit<Pick['opts'], 'source'>): Promise<Pick | null> {
    const [minRating, maxRating] = rangeOf(cfg, (await this.source.deps.rating()).rating);
    const puzzle = await this.source.deps.nextPuzzle({ themes: cfg.themes, minRating, maxRating, exclude });
    return puzzle && { puzzle, opts: { ...opts, source: 'bank' } };
  }
}
