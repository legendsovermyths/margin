import type { Game, TimeClass } from '../types';
import type { Rating } from './glicko2';
import { chesscomToPuzzle, computeStats, measured, pointsBelow, withinSet, type Attempt } from './puzzles';

const DAY = 86_400_000;
const WINDOW_DAYS = 90;
const LAST_GAMES = 10;
/** How far a player's puzzle rating typically sits from the one their game rating suggests. */
const GAME_SD = 250;

export interface GameRating {
  rating: number;
  timeClass: TimeClass;
  games: number;
}

const median = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/**
 * Your chess.com rating from recent rated games: the middle of the last ten
 * in whichever of rapid and blitz you play more, so one bad evening doesn't
 * move it. Bullet counts only when there is nothing slower; daily games never do.
 */
export function recentGameRating(games: readonly Game[], now: number): GameRating | undefined {
  const byClass = new Map<TimeClass, { at: number; rating: number }[]>();
  for (const g of games) {
    if (g.source !== 'chesscom' || !g.myColor || g.rated === false || now - g.playedAt > WINDOW_DAYS * DAY) continue;
    const rating = (g.myColor === 'w' ? g.white : g.black).rating;
    if (!rating) continue;
    byClass.set(g.timeClass, [...(byClass.get(g.timeClass) ?? []), { at: g.playedAt, rating }]);
  }
  const count = (c: TimeClass) => byClass.get(c)?.length ?? 0;
  const pick: TimeClass = count('rapid') || count('blitz') ? (count('rapid') >= count('blitz') ? 'rapid' : 'blitz') : 'bullet';
  const list = (byClass.get(pick) ?? []).sort((a, b) => b.at - a.at).slice(0, LAST_GAMES);
  if (!list.length) return undefined;
  return { rating: Math.round(median(list.map((x) => x.rating))), timeClass: pick, games: list.length };
}

/**
 * The puzzle level to train at: your puzzle rating and the one your game
 * rating suggests, each weighted by how sure it is. A new player is placed
 * mostly by their games; after a few dozen puzzles, by the puzzles. Only used
 * to choose puzzles: the stored rating is never changed by it.
 */
export function trainingLevel(puzzle: Rating, game?: GameRating): number {
  if (!game) return Math.round(puzzle.rating);
  const wp = 1 / puzzle.rd ** 2;
  const wg = 1 / GAME_SD ** 2;
  return Math.round((puzzle.rating * wp + chesscomToPuzzle(game.rating) * wg) / (wp + wg));
}

/** Results on a theme before they count half. */
const THEME_TRUST = 12;

/**
 * How far from your level a theme should be set, from how you do on it
 * against the rest: a tactic you often miss starts lower, where it can be
 * learnt, and one you see easily starts higher. Few results move it little.
 */
export function themeOffsets(attempts: readonly (Attempt & { source: string })[]): (theme: string) => number {
  const stats = computeStats(measured(attempts));
  return (theme) => {
    const t = stats.themes.find((x) => x.theme === theme);
    if (!t || stats.performance === undefined) return 0;
    const gap = (t.performance - stats.performance) * (t.attempts / (t.attempts + THEME_TRUST));
    return Math.round(Math.min(150, Math.max(-200, gap)));
  };
}

/** The puzzle ratings a player at `level` solves about `success` (0–1) of. */
export function rangeFor(level: number, success: number, width = 60): [number, number] {
  const mid = withinSet(level - pointsBelow(success));
  return [mid - width, mid + width];
}
