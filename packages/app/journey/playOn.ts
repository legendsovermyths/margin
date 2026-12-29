import type { GameSummary, WinprobOutput } from '@margin/core/pipeline/passes';
import { rangeOf, WON } from '@margin/core/play/play';
import type { Game, Ply } from '@margin/core/types';

/** A position you were winning in a game you didn't win, to play out against Stockfish. */
export interface PlayOn {
  gameId: string;
  /** Position to start from, with you to move. */
  ply: number;
  opponent: string;
  playedAt: number;
  /** Your winning chances there. */
  chances: number;
}

/** Games looked at, the latest first. */
const MOST = 5;
/** So early or so late in a game there is little left to practise. */
const FROM = 16;
const LEFT = 6;

/** From each of your latest won games that got away: the last moment you were still winning, before it slipped. */
export async function playOnPositions(d: { games: readonly Game[]; summaries: readonly GameSummary[]; plies(id: string): Promise<Ply[]>; winprob(id: string): Promise<WinprobOutput | undefined> }): Promise<PlayOn[]> {
  const by = new Map(d.games.map((g) => [g.id, g]));
  const thrown = d.summaries
    .filter((s) => s.myColor && s.play && s.result !== '*' && by.has(s.gameId) && rangeOf(s.play, s.myColor).high >= WON && s.result !== (s.myColor === 'w' ? '1-0' : '0-1'))
    .sort((a, b) => b.playedAt - a.playedAt);
  const out: PlayOn[] = [];
  for (const s of thrown) {
    if (out.length >= MOST) break;
    const g = by.get(s.gameId)!;
    const [plies, win] = await Promise.all([d.plies(s.gameId), d.winprob(s.gameId)]);
    if (!win) continue;
    const mine = (i: number) => (s.myColor === 'w' ? win.winsWhite[i]! : 100 - win.winsWhite[i]!);
    // The position before the move that let it go; at the end of the game, when it was given up while winning.
    let at = -1;
    for (let i = FROM; i < plies.length; i++) if (plies[i]!.color === s.myColor && mine(i) >= WON) at = i;
    const over = mine(plies.length) >= WON && plies.at(-1)!.color !== s.myColor && !plies.at(-1)!.san.endsWith('#');
    if (over) at = plies.length;
    if (at < FROM || (!over && plies.length - at < LEFT)) continue;
    out.push({ gameId: g.id, ply: at, opponent: (s.myColor === 'w' ? g.black : g.white).name, playedAt: g.playedAt, chances: Math.round(mine(at)) });
  }
  return out;
}

/** An opponent about your own strength, among those Stockfish can play. */
export function sparringElo(rating: number | undefined, choices: readonly (number | null)[]): number | null {
  const elos = choices.filter((c): c is number => c !== null);
  if (!elos.length) return null;
  const want = rating ?? elos[0]!;
  return elos.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
}
