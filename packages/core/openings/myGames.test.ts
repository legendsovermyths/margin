import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lineMoves } from '../analysis/variation';
import { buildGame, parsePgnGames } from '../chess/pgn';
import { INITIAL_FEN, fenKey } from '../chess/position';
import type { Color, Game, MoveClass, Ply } from '../types';
import { DEFAULT_FILTERS, lichessQuery, toggled } from './filters';
import { briefOf, countsText, myGamesAt, scorePct, type MyGamesSource } from './myGames';

type Item = { game: Game; plies: Ply[] };

function library(items: Item[], graded: Record<string, MoveClass> = {}): MyGamesSource {
  return {
    playedAt: async (key) => items.flatMap((i) => i.plies.filter((p) => p.fenKeyBefore === key).map((p) => ({ gameId: p.gameId, index: p.index, uci: p.uci }))),
    games: async () => new Map(items.map((i) => [i.game.id, briefOf(i.game)])),
    grades: async (moves) => moves.map((m) => graded[`${m.gameId}/${m.index}`]),
  };
}

let n = 0;
function played(moves: string, result: string, myColor: Color | undefined, extra: Partial<Game> = {}): Item {
  const pgn = `[White "Ann"]\n[Black "Bob"]\n[Result "${result}"]\n\n${moves} ${result}`;
  const { game, plies } = buildGame(parsePgnGames(pgn)[0]!, { source: 'pgn', pgn });
  const id = `g${++n}`;
  return { game: { ...game, id, myColor, playedAt: n, timeClass: 'blitz', ...extra }, plies: plies.map((p) => ({ ...p, gameId: id })) };
}
const after = (...ucis: string[]) => lineMoves(INITIAL_FEN, ucis).at(-1)!.fen;

describe('myGamesAt', () => {
  it("keeps your moves apart from your opponents', with results from your side", async () => {
    const items = [played('1. e4 e5', '1-0', 'w'), played('1. e4 c5', '0-1', 'w'), played('1. d4 d5', '1/2-1/2', 'w'), played('1. e4 e6', '1-0', 'b')];
    const r = await myGamesAt(INITIAL_FEN, library(items));
    expect(r.yours).toMatchObject({ games: 3, won: 1, drawn: 1, lost: 1 });
    expect(r.yours.moves.map((m) => [m.san, m.games, countsText(m)])).toEqual([['e4', 2, '1 won, 1 lost'], ['d4', 1, '1 drawn']]);
    expect(r.theirs.moves).toMatchObject([{ san: 'e4', games: 1, won: 0, lost: 1 }]);
    expect(r.recent[0]).toMatchObject({ opponent: 'Ann', outcome: 'lost', ply: 0, san: 'e4' });
    expect(scorePct(r.yours)).toBe(50);
  });

  it('finds transpositions, and counts a repeated position once', async () => {
    const items = [played('1. d4 Nf6 2. c4 e6', '1-0', 'w'), played('1. c4 Nf6 2. d4 g6', '1-0', 'w'), played('1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 d5', '0-1', 'w')];
    const lib = library(items);
    expect((await myGamesAt(after('d2d4', 'g8f6', 'c2c4'), lib)).theirs).toMatchObject({ games: 2, moves: [{ san: 'e6' }, { san: 'g6' }] });
    const start = await myGamesAt(INITIAL_FEN, lib);
    expect(start.yours.moves.find((m) => m.san === 'Nf3')).toMatchObject({ games: 1, lost: 1 });
    expect(start.recent).toHaveLength(3);
  });

  it('counts mistakes only where a review graded your move', async () => {
    const items = [played('1. e4 e5 2. Qh5', '0-1', 'w'), played('1. e4 e5 2. Qh5', '0-1', 'w'), played('1. e4 e5 2. Qh5', '0-1', 'w')];
    const r = await myGamesAt(after('e2e4', 'e7e5'), library(items, { [`${items[0]!.game.id}/2`]: 'mistake', [`${items[1]!.game.id}/2`]: 'inaccuracy' }));
    expect(r.yours.moves[0]).toMatchObject({ san: 'Qh5', games: 3, reviewed: 2, mistakes: 1 });
  });

  it('filters by time class and sets aside games without a side', async () => {
    const items = [played('1. e4', '1-0', 'w'), played('1. e4', '1-0', 'w', { timeClass: 'rapid' }), played('1. e4', '1-0', undefined)];
    const r = await myGamesAt(INITIAL_FEN, library(items), 'rapid');
    expect([r.yours.games, r.unknownSide]).toEqual([1, 0]);
    expect((await myGamesAt(INITIAL_FEN, library(items))).unknownSide).toBe(1);
  });

  it('agrees with a plain scan of real games at every position', async () => {
    const games = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/chesscom-recent-12.json'), 'utf8')) as { pgn: string; me: Color }[];
    const items = games.map((g, i) => {
      const b = buildGame(parsePgnGames(g.pgn)[0]!, { source: 'chesscom', pgn: g.pgn });
      return { game: { ...b.game, id: `r${i}`, myColor: g.me }, plies: b.plies.map((p) => ({ ...p, gameId: `r${i}` })) };
    });
    const lib = library(items);
    let shared = 0;
    for (const p of items.flatMap((i) => i.plies)) {
      const r = await myGamesAt(p.fenBefore, lib);
      const pairs = new Set(items.flatMap((i) => i.plies.filter((q) => fenKey(q.fenBefore) === fenKey(p.fenBefore)).map((q) => `${q.gameId} ${q.uci}`)));
      const counted = [...r.yours.moves, ...r.theirs.moves].reduce((a, m) => a + m.games, 0);
      expect(counted).toBe(pairs.size);
      if (pairs.size > 1) shared++;
    }
    expect(shared).toBeGreaterThan(10);
  });
});

describe('explorer filters', () => {
  it('asks for what was always asked for by default, and never for nothing', () => {
    expect(lichessQuery(DEFAULT_FILTERS)).toEqual({ speeds: ['blitz', 'rapid', 'classical'], ratings: [1600, 1800, 2000, 2200, 2500] });
    expect(toggled(['a'], 'a')).toEqual(['a']);
    expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
  });
});
