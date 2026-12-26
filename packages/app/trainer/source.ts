import type { Game } from '@margin/core/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import { SLOTS } from '@margin/core/trainer/daily';
import type { Rating } from '@margin/core/trainer/glicko2';
import { rangeFor, recentGameRating, trainingLevel } from '@margin/core/trainer/level';
import { allowedFromGame, ownPuzzlesFromGame, quietFromGame, rankOwnPuzzles } from '@margin/core/trainer/ownPuzzles';
import { hintTheme, solverColor, type Puzzle } from '@margin/core/trainer/puzzles';
import type { Kept, KeptKey } from '@margin/core/sync/records';
import type { PuzzleAttemptRow, PuzzleReviewRow } from '../db/rows';
import type { PuzzleQuery } from '../puzzles/types';
import type { StartOptions } from './session';

/** What training reads; each app supplies its own database and puzzle bank. */
export interface SourceDeps {
  attempts(): Promise<PuzzleAttemptRow[]>;
  reviews(): Promise<PuzzleReviewRow[]>;
  games(): Promise<Game[]>;
  summaries(): Promise<GameSummary[]>;
  review(gameId: string): Promise<{ plies: Parameters<typeof ownPuzzlesFromGame>[1]; annotations: Parameters<typeof ownPuzzlesFromGame>[2] }>;
  rating(): Promise<Rating>;
  nextPuzzle(q: PuzzleQuery): Promise<Puzzle | null>;
  /** Lengthen a puzzle from your games with the engine. */
  extend(p: Puzzle): Promise<Puzzle>;
  /** Where you are in training, kept on the device and synced (see KEPT_RECORDS). */
  load<T>(key: KeptKey): Promise<Kept<T> | undefined>;
  save(key: KeptKey, value: unknown, at: number): Promise<void>;
  /** Bring in what other devices did, when signed in. */
  sync?(): Promise<void>;
}

/** A puzzle and how to play it. */
export interface Pick {
  puzzle: Puzzle;
  opts: StartOptions;
}

interface FromGames {
  /** Positions you got wrong. */
  own: Puzzle[];
  /** What your mistakes allowed, from the other side. */
  allowed: Puzzle[];
  /** Positions with no tactic. */
  quiet: Puzzle[];
}

/** Your own positions come from this many of your latest reviewed games. */
const OWN_GAMES = 30;
/** Quiet positions needed before "Your move" can ask whether there is a tactic. */
export const MIN_QUIET = 3;
/** How often there is one. */
const TACTIC_SHARE = 0.6;

const PROMPT = {
  judge: 'Is there a tactic? Play your move',
  hold: 'Find the move that holds',
};

/** The better of a few candidates: the tactic is the point of the puzzle, solvers liked it, and enough of them tried it. */
function worth(p: Puzzle, theme?: string): number {
  return (theme && hintTheme(p) === theme ? 1 : 0) + p.popularity / 100 + Math.min(1, Math.log10(p.plays + 1) / 4);
}

/** Puzzles from the set that were tried lately, newest first, so they aren't served again. Your own positions have ids the set doesn't know. */
export function recentBankIds(attempts: readonly PuzzleAttemptRow[], limit = 3000): string[] {
  return [...attempts]
    .sort((a, b) => b.at - a.at)
    .map((a) => a.puzzleId)
    .filter((id) => !id.includes(':'))
    .slice(0, limit);
}

/** Where every training puzzle comes from, shared by today's session and Practice. */
export class PuzzleSource {
  /** By game and analysis time: reading a review is the slow part. */
  private cache = new Map<string, FromGames>();

  constructor(
    readonly deps: SourceDeps,
    private readonly random: () => number = Math.random,
  ) {}

  everything() {
    return Promise.all([this.deps.attempts(), this.deps.reviews(), this.deps.games(), this.deps.summaries()]);
  }

  async fromGames(games: readonly Game[], limit = OWN_GAMES): Promise<FromGames> {
    const recent = games
      .filter((g) => g.analysedAt && g.myColor)
      .sort((a, b) => b.playedAt - a.playedAt)
      .slice(0, limit);
    const out: FromGames = { own: [], allowed: [], quiet: [] };
    for (const g of recent) {
      const key = `${g.id}@${g.analysedAt}`;
      let found = this.cache.get(key);
      if (!found) {
        const { plies, annotations } = await this.deps.review(g.id);
        found = { own: ownPuzzlesFromGame(g, plies, annotations), allowed: allowedFromGame(g, plies, annotations), quiet: quietFromGame(g, plies, annotations) };
        this.cache.set(key, found);
      }
      out.own.push(...found.own);
      out.allowed.push(...found.allowed);
      out.quiet.push(...found.quiet);
    }
    return out;
  }

  async level(games: readonly Game[], now: number): Promise<number> {
    return trainingLevel(await this.deps.rating(), recentGameRating(games, now));
  }

  /** A position you got wrong. */
  async mistake(p: Puzzle): Promise<Pick> {
    return { puzzle: await this.deps.extend(p), opts: { source: 'games', rated: false } };
  }

  /** "Your move": a tactic about six times in ten, otherwise a quiet position. You aren't told which. */
  async judge(level: number, games: readonly Game[], attempts: readonly PuzzleAttemptRow[], now: number): Promise<Pick | null> {
    const opts = { rated: false, mode: 'judge' as const, prompt: PROMPT.judge, blind: true };
    const quiet = this.fresh((await this.fromGames(games)).quiet, attempts, now)[0];
    if (quiet && this.random() >= TACTIC_SHARE) return { puzzle: quiet, opts: { ...opts, source: 'games' } };
    const tactic = await this.fromSet(level, SLOTS.judge.success, [], attempts);
    return tactic && { puzzle: tactic.puzzle, opts: { ...opts, source: 'bank' } };
  }

  /** What one of your mistakes allowed, seen from the other side, or a position where one move holds. */
  async defend(level: number, games: readonly Game[], attempts: readonly PuzzleAttemptRow[], now: number): Promise<Pick | null> {
    const allowed = this.fresh((await this.fromGames(games)).allowed, attempts, now)[0];
    if (allowed && this.random() < 0.5) {
      const side = solverColor(allowed) === 'white' ? 'White' : 'Black';
      return { puzzle: await this.deps.extend(allowed), opts: { source: 'games', rated: false, prompt: `You played ${allowed.source!.played}. What did it allow ${side}?` } };
    }
    const pick = await this.fromSet(level, SLOTS.defend.success, ['defensiveMove'], attempts);
    return pick && { puzzle: pick.puzzle, opts: { ...pick.opts, prompt: PROMPT.hold } };
  }

  private fresh(pool: readonly Puzzle[], attempts: readonly PuzzleAttemptRow[], now: number): Puzzle[] {
    return rankOwnPuzzles(pool, attempts, { now, today: '' });
  }

  /**
   * A fresh puzzle from the set at the wanted difficulty; the range widens,
   * then the theme goes, when there is none. With `of`, the best of that many.
   */
  async fromSet(level: number, success: number, themes: string[], attempts: readonly PuzzleAttemptRow[], of = 1): Promise<Pick | null> {
    const exclude = recentBankIds(attempts);
    const seen = new Set(exclude);
    let any: Puzzle | null = null;
    for (const t of themes.length ? [themes, []] : [[]])
      for (const width of [60, 150, 400]) {
        const [minRating, maxRating] = rangeFor(level, success, width);
        let best: Puzzle | null = null;
        for (let i = 0; i < of; i++) {
          const p = await this.deps.nextPuzzle({ themes: t, minRating, maxRating, exclude });
          any ??= p;
          // The bank repeats a puzzle only when every match has been seen.
          if (!p || seen.has(p.id)) break;
          if (!best || worth(p, t[0]) > worth(best, t[0])) best = p;
        }
        if (best) return { puzzle: best, opts: { source: 'bank', rated: true } };
      }
    return any && { puzzle: any, opts: { source: 'bank', rated: true } };
  }
}
