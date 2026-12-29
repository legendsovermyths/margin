import type { TimeClass } from '../types';
import { CLASS_NAME } from './milestones';
import type { RatedGame } from './ratings';

/** One speed at a glance: where the rating is, where it has been, and how things are going. */
export interface Overview {
  timeClass: TimeClass;
  rating: number;
  peak: { rating: number; at: number };
  /** Rating now against the last game before `MONTH` ago, or against the first when all games are newer. */
  change?: { by: number; days: number };
  won: number;
  drawn: number;
  lost: number;
  /** Wins (above 0) or losses (below) in a row up to now. */
  run: number;
  /** The last ten results, oldest first. */
  form: (0 | 0.5 | 1)[];
  bestWin?: { gameId: string; opponent: string; rating: number };
  points: { at: number; rating: number; gameId: string }[];
}

/** What chess.com says itself; its peak counts games that were never fetched. */
export interface ChesscomStats {
  at: number;
  best?: Partial<Record<TimeClass, { rating: number; at: number }>>;
  current?: Partial<Record<TimeClass, number>>;
  puzzles?: number;
}

const DAY = 86_400_000;
const MONTH = 30 * DAY;

export function overviewOf(rated: readonly RatedGame[], timeClass: TimeClass, now: number, chesscom?: ChesscomStats): Overview | undefined {
  const list = rated.filter((g) => g.timeClass === timeClass);
  const last = list.at(-1);
  if (!last) return undefined;
  // The first rating is a starting guess; a peak only counts once it was earned.
  const top = list.slice(Math.min(10, list.length - 1)).reduce((a, g) => (g.rating > a.rating ? g : a));
  const theirs = chesscom?.best?.[timeClass];
  const peak = theirs && theirs.rating > top.rating && list.length > 10 ? theirs : { rating: top.rating, at: top.at };
  const then = [...list].reverse().find((g) => now - g.at >= MONTH) ?? list[0]!;
  const days = Math.round((now - then.at) / DAY);
  let run = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i]!.score;
    if (s === 0.5 || (run && Math.sign(run) !== (s ? 1 : -1))) break;
    run += s ? 1 : -1;
  }
  const win = list.filter((g) => g.score === 1 && g.theirs).sort((a, b) => b.theirs! - a.theirs!)[0];
  return {
    timeClass,
    rating: last.rating,
    peak,
    ...(then !== last ? { change: { by: last.rating - then.rating, days: Math.max(1, days) } } : {}),
    won: list.filter((g) => g.score === 1).length,
    drawn: list.filter((g) => g.score === 0.5).length,
    lost: list.filter((g) => g.score === 0).length,
    run,
    form: list.slice(-10).map((g) => g.score),
    ...(win ? { bestWin: { gameId: win.gameId, opponent: win.opponent, rating: win.theirs! } } : {}),
    points: list.map((g) => ({ at: g.at, rating: g.rating, gameId: g.gameId })),
  };
}

/** One true and useful line on how things are going now. After losses it says something that helps, and never cheers. */
export function formLine(o: Overview, thrown = 0): string | undefined {
  const below = o.peak.rating - o.rating;
  if (o.run <= -3) {
    const losses = -o.run;
    if (thrown >= 2) return `${losses} losses in a row, and you were winning in ${thrown === losses ? (losses === 2 ? 'both' : 'all of them') : `${thrown} of them`}. The chances are there.`;
    return `${losses} losses in a row. A break often helps more than one more game.`;
  }
  if (o.run >= 3) return `${o.run} wins in a row.`;
  if (below === 0) return `You’re at your highest ${CLASS_NAME[o.timeClass]} rating.`;
  if (below <= 25) return `${below} ${below === 1 ? 'point' : 'points'} from your highest ${CLASS_NAME[o.timeClass]} rating.`;
  return undefined;
}
