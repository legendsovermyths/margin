import type { Color, Game } from '../types';

/**
 * Whose standard a player's moves are judged by: their rating in that game,
 * a chess.com rating chosen in Settings, or full strictness.
 */
export type Level = 'auto' | 'strict' | number;

/** Levels to choose from in Settings, as chess.com rapid ratings. */
export const LEVELS: readonly number[] = [400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000];

/** Lichess ≈ 0.8082·chess.com + 592: a fit of rapid ratings from published studies, so an estimate. */
export function chesscomToLichess(cc: number): number {
  return Math.round(0.8082 * cc + 592);
}

export function lichessToChesscom(li: number): number {
  return Math.round((li - 592) / 0.8082);
}

type RatedGame = Pick<Game, 'white' | 'black'> & Partial<Pick<Game, 'source' | 'headers' | 'myColor'>>;

function onChesscom(g: RatedGame): boolean {
  return g.source === 'chesscom' || /chess\.com/i.test(`${g.headers?.Site ?? ''} ${g.headers?.Link ?? ''}`);
}

/** A player's rating in this game on the Lichess scale, which every level rule uses; undefined when unrated. */
export function lichessRating(g: RatedGame, color: Color): number | undefined {
  const r = (color === 'w' ? g.white : g.black).rating;
  if (!r) return undefined;
  return onChesscom(g) ? chesscomToLichess(r) : r;
}

/**
 * The rating (Lichess scale) to judge a player at. A level chosen in Settings
 * is the owner's own, so their opponents keep the rating they had.
 */
export function levelFor(g: RatedGame, color: Color, level: Level): number | undefined {
  if (typeof level === 'number' && (!g.myColor || g.myColor === color)) return chesscomToLichess(level);
  return lichessRating(g, color);
}

/** The level that decides which moves need a closer look: doubt is judged on the strict curve as well, so strict grading needs no other searches. */
export function doubtLevel(level: Level): Level {
  return level === 'strict' ? 'auto' : level;
}

/** Settings from before levels existed only had rating-aware grading on or off. */
export function readLevel(level: unknown, ratingAware?: unknown): Level {
  if (level === 'auto' || level === 'strict') return level;
  if (typeof level === 'number' && LEVELS.includes(level)) return level;
  return ratingAware === false ? 'strict' : 'auto';
}
