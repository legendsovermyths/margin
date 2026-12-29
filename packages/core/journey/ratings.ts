import type { Color, Game, TimeClass } from '../types';

/**
 * Your rating over time, read from your games. chess.com writes each player's
 * rating *after* the game into it, so the winner always looks the stronger:
 * the ratings two players sat down with are worked out from the game before.
 */
export type OwnGame = Pick<Game, 'id' | 'source' | 'white' | 'black' | 'result' | 'termination' | 'timeClass' | 'rated' | 'playedAt' | 'myColor'> & Partial<Pick<Game, 'headers'>>;

export interface RatedGame {
  gameId: string;
  at: number;
  timeClass: TimeClass;
  color: Color;
  score: 0 | 0.5 | 1;
  /** Your rating after the game. */
  rating: number;
  opponent: string;
  /** Your rating and theirs as the game began; unknown for the first game and after a gap. */
  before?: number;
  theirs?: number;
  change?: number;
}

/** What chess.com says itself; its peak counts games that were never fetched. */
export interface ChesscomStats {
  at: number;
  best?: Partial<Record<TimeClass, { rating: number; at: number }>>;
  current?: Partial<Record<TimeClass, number>>;
  /** Rated games played at each speed. */
  games?: Partial<Record<TimeClass, number>>;
  puzzles?: number;
}

/** chess.com's count and ours can differ by the odd game. */
const ODD = 0.03;

/**
 * Whether all your games at a speed are here (at every speed, without one), by
 * chess.com's own count. Only then can a game be called the first or the best.
 */
export function hasAll(rated: readonly RatedGame[], chesscom: ChesscomStats | undefined, timeClass?: TimeClass): boolean {
  const counts = chesscom?.games;
  if (!counts) return false;
  return (timeClass ? [timeClass] : (Object.keys(counts) as TimeClass[])).every((c) => {
    const n = counts[c];
    return n !== undefined && rated.filter((g) => g.timeClass === c && g.at <= chesscom.at).length >= n - Math.ceil(n * ODD);
  });
}

/** A bigger step than this between two games means that some between them are missing, or the rating was still settling. */
const MOST_IN_ONE = 40;

export const scoreOf = (g: Pick<Game, 'result' | 'myColor'>): 0 | 0.5 | 1 | undefined =>
  g.result === '*' || !g.myColor ? undefined : g.result === '1/2-1/2' ? 0.5 : (g.result === '1-0') === (g.myColor === 'w') ? 1 : 0;

/** Your rated chess.com games in the order they were played. */
export function ratedGames(games: readonly OwnGame[]): RatedGame[] {
  const last = new Map<TimeClass, number>();
  return games
    .filter((g) => g.source === 'chesscom' && g.myColor && g.rated !== false && g.playedAt)
    .sort((a, b) => a.playedAt - b.playedAt || a.id.localeCompare(b.id))
    .flatMap((g): RatedGame[] => {
      const [me, them] = g.myColor === 'w' ? [g.white, g.black] : [g.black, g.white];
      const score = scoreOf(g);
      if (!me.rating || score === undefined) return [];
      const prev = last.get(g.timeClass);
      last.set(g.timeClass, me.rating);
      const change = prev === undefined ? undefined : me.rating - prev;
      const known = change !== undefined && Math.abs(change) <= MOST_IN_ONE;
      return [
        {
          gameId: g.id,
          at: g.playedAt,
          timeClass: g.timeClass,
          color: g.myColor!,
          score,
          rating: me.rating,
          opponent: them.name,
          // What one side gains the other loses, near enough.
          ...(known ? { before: prev, change, ...(them.rating ? { theirs: them.rating + change } : {}) } : {}),
        },
      ];
    });
}

/** The speed you play most, by games in the last 90 days, else over all. */
export function mainClass(games: readonly RatedGame[], now: number): TimeClass | undefined {
  const count = (xs: readonly RatedGame[]) => {
    const by = new Map<TimeClass, number>();
    for (const g of xs) by.set(g.timeClass, (by.get(g.timeClass) ?? 0) + 1);
    return [...by].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  return count(games.filter((g) => now - g.at < 90 * 86_400_000)) ?? count(games);
}
