import { fenKey, sanOfUci } from '../chess/position';
import type { Color, Game, MoveClass, TimeClass } from '../types';

/** What "My games" needs to know about a game. */
export type GameBrief = Pick<Game, 'id' | 'white' | 'black' | 'result' | 'myColor' | 'timeClass' | 'playedAt'>;

export function briefOf(g: Game): GameBrief {
  return { id: g.id, white: g.white, black: g.black, result: g.result, myColor: g.myColor, timeClass: g.timeClass, playedAt: g.playedAt };
}

/** A move played in one of the library's games. */
export interface PlayedMove {
  gameId: string;
  /** The ply's index: how many moves of the game led to the position. */
  index: number;
  uci: string;
}

/** The library, as each app stores it. */
export interface MyGamesSource {
  /** Every move played from a position, whatever order of moves led to it. */
  playedAt(fenKey: string): Promise<PlayedMove[]>;
  games(): Promise<ReadonlyMap<string, GameBrief>>;
  /** The review's grade of each move; undefined where the game has no review. */
  grades(moves: readonly PlayedMove[]): Promise<(MoveClass | undefined)[]>;
}

export interface MyMove {
  uci: string;
  san: string;
  games: number;
  won: number;
  drawn: number;
  lost: number;
  /** Of `games`, how many have a review, and in how many of those the move was a mistake. Your own moves only. */
  reviewed: number;
  mistakes: number;
}

/** Moves from the position by one side: yours, or your opponents'. */
export interface MyMoves {
  games: number;
  won: number;
  drawn: number;
  lost: number;
  moves: MyMove[];
}

export interface MyRecentGame {
  id: string;
  /** Where in the game the position is. */
  ply: number;
  opponent: string;
  /** From your side; undefined for a game without a result. */
  outcome?: Outcome;
  timeClass: TimeClass;
  playedAt: number;
  san: string;
}

export interface MyGames {
  yours: MyMoves;
  theirs: MyMoves;
  /** The latest games with the position. */
  recent: MyRecentGame[];
  /** Games with the position where it isn't known which side was yours. */
  unknownSide: number;
  /** Games in the library, wherever they went. */
  library: number;
}

type Outcome = 'won' | 'drawn' | 'lost';

export const RECENT_GAMES = 5;
/** Below this many games, results are given as counts: a percentage would say too much. */
export const ENOUGH_GAMES = 5;
/** Grades are looked up for at most this many games. Only the first moves of a big library go over it. */
const MAX_GRADED = 300;

const MISTAKES = new Set<MoveClass>(['mistake', 'blunder', 'miss']);

function outcome(g: GameBrief): Outcome | undefined {
  if (g.result === '1/2-1/2') return 'drawn';
  if (g.result !== '1-0' && g.result !== '0-1') return undefined;
  return (g.result === '1-0') === (g.myColor === 'w') ? 'won' : 'lost';
}

/** Your score with a move, 0–100: a draw is half a win. */
export function scorePct(m: Pick<MyMoves, 'won' | 'drawn' | 'lost'>): number {
  const n = m.won + m.drawn + m.lost;
  return n ? Math.round(((m.won + m.drawn / 2) / n) * 100) : 0;
}

/** "2 won, 1 lost" */
export function countsText(m: Pick<MyMoves, 'won' | 'drawn' | 'lost'>): string {
  return [m.won && `${m.won} won`, m.drawn && `${m.drawn} drawn`, m.lost && `${m.lost} lost`].filter(Boolean).join(', ') || 'No result';
}

/** Why there is nothing to show, or undefined when there is. */
export function noGamesText(r: MyGames, time: TimeClass | 'all'): string | undefined {
  if (r.yours.games + r.theirs.games) return undefined;
  if (!r.library) return 'Import your games and they show here, with how each move worked out for you.';
  if (r.unknownSide) return `${r.unknownSide === 1 ? '1 game has' : `${r.unknownSide} games have`} this position, but not which side was yours. Import with your chess.com username to see them here.`;
  return `None of your ${time === 'all' ? '' : `${time} `}games reached this position.`;
}

/** What you and your opponents played from `fen`, and how those games went for you. */
export async function myGamesAt(fen: string, source: MyGamesSource, time: TimeClass | 'all' = 'all'): Promise<MyGames> {
  const [played, games] = await Promise.all([source.playedAt(fenKey(fen)), source.games()]);
  const turn: Color = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  // A game that repeats the position counts once for each different move.
  const once = new Map<string, PlayedMove & { game: GameBrief }>();
  const unknown = new Set<string>();
  for (const p of [...played].sort((a, b) => a.index - b.index)) {
    const game = games.get(p.gameId);
    if (!game || (time !== 'all' && game.timeClass !== time)) continue;
    if (!game.myColor) unknown.add(game.id);
    else if (!once.has(`${p.gameId} ${p.uci}`)) once.set(`${p.gameId} ${p.uci}`, { ...p, game });
  }
  const all = [...once.values()];
  const mine = all.filter((p) => p.game.myColor === turn);
  const grades = mine.length <= MAX_GRADED ? await source.grades(mine) : [];

  const seen = new Set<string>();
  const recent: MyRecentGame[] = [];
  for (const p of all.sort((a, b) => b.game.playedAt - a.game.playedAt || a.index - b.index)) {
    if (seen.has(p.gameId)) continue;
    seen.add(p.gameId);
    recent.push({
      id: p.gameId,
      ply: p.index,
      opponent: (p.game.myColor === 'w' ? p.game.black : p.game.white).name,
      outcome: outcome(p.game),
      timeClass: p.game.timeClass,
      playedAt: p.game.playedAt,
      san: sanOfUci(fen, p.uci) ?? p.uci,
    });
    if (recent.length === RECENT_GAMES) break;
  }

  const gradeOf = new Map(mine.map((p, i) => [p, grades[i]]));
  return {
    yours: tally(fen, mine, (p) => gradeOf.get(p)),
    theirs: tally(fen, all.filter((p) => p.game.myColor !== turn), () => undefined),
    recent,
    unknownSide: unknown.size,
    library: games.size,
  };
}

function tally<T extends PlayedMove & { game: GameBrief }>(fen: string, played: readonly T[], grade: (p: T) => MoveClass | undefined): MyMoves {
  const total: MyMoves = { games: 0, won: 0, drawn: 0, lost: 0, moves: [] };
  const moves = new Map<string, MyMove>();
  const counted = new Set<string>();
  for (const p of played) {
    let m = moves.get(p.uci);
    if (!m) moves.set(p.uci, (m = { uci: p.uci, san: sanOfUci(fen, p.uci) ?? p.uci, games: 0, won: 0, drawn: 0, lost: 0, reviewed: 0, mistakes: 0 }));
    const o = outcome(p.game);
    m.games++;
    if (o) m[o]++;
    const g = grade(p);
    if (g) m.reviewed++;
    if (g && MISTAKES.has(g)) m.mistakes++;
    if (counted.has(p.gameId)) continue;
    counted.add(p.gameId);
    total.games++;
    if (o) total[o]++;
  }
  total.moves = [...moves.values()].sort((a, b) => b.games - a.games || a.san.localeCompare(b.san));
  return total;
}
