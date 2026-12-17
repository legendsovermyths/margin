import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildGame, parsePgnGames, splitPgn } from './pgn';
import { fenKey, pvToSan, sanOfUci } from './position';

const blitz = readFileSync(resolve(__dirname, '../../../tests/fixtures/chesscom-blitz.pgn'), 'utf8');

describe('parsePgnGames', () => {
  it('parses a real chess.com game with clocks', () => {
    const [g] = parsePgnGames(blitz);
    expect(g).toBeDefined();
    expect(g!.error).toBeUndefined();
    expect(g!.moves).toHaveLength(43);
    expect(g!.moves[0]).toMatchObject({ san: 'e4', uci: 'e2e4', color: 'w', clockMs: 178_900, legalMoveCount: 20 });
    const castle = g!.moves.find((m) => m.san === 'O-O-O');
    expect(castle?.uci).toBe('e1c1');
    expect(castle?.isCastle).toBe(true);
    const { game, plies } = buildGame(g!, { source: 'chesscom', pgn: blitz, myUsername: 'magnuscarlsen' });
    expect(game.myColor).toBe('w');
    expect(game.timeControl).toMatchObject({ baseSec: 180, incSec: 1 });
    expect(game.timeClass).toBe('blitz');
    expect(game.result).toBe('1-0');
    expect(plies[0]!.timeSpentMs).toBe(2_100);
    expect(plies[1]!.timeSpentMs).toBe(15_600);
    expect(plies[2]!.moveNumber).toBe(2);
    expect(plies[1]!.fenKeyBefore).toBe(plies[0]!.fenKeyAfter);
  });

  it('supports FEN starts and stops at illegal moves', () => {
    const pgn = '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 Kd7 2. Qh5 *';
    const [g] = parsePgnGames(pgn);
    expect(g!.initialFen).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
    expect(g!.moves.map((m) => m.san)).toEqual(['e4', 'Kd7']);
    expect(g!.error).toMatch(/Illegal move Qh5/);
  });

  it('splits multi-game PGN', () => {
    const two = `${blitz}\n\n${blitz}`;
    expect(splitPgn(two)).toHaveLength(2);
    expect(parsePgnGames(two)).toHaveLength(2);
  });
});

describe('position helpers', () => {
  it('fenKey drops move counters', () => {
    expect(fenKey('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')).toBe(
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -',
    );
  });
  it('converts UCI to SAN incl. castling and promotion', () => {
    expect(sanOfUci('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1')).toBe('O-O');
    expect(sanOfUci('8/P7/8/8/8/8/8/k6K w - - 0 1', 'a7a8q')).toBe('a8=Q+');
    expect(sanOfUci('8/8/8/8/8/8/8/k6K w - - 0 1', 'e2e4')).toBeUndefined();
    expect(pvToSan('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ['e2e4', 'e7e5', 'g1f3', 'zz'])).toEqual(['e4', 'e5', 'Nf3']);
  });
});
