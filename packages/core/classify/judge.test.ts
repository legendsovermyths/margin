import { describe, expect, it } from 'vitest';
import { buildGame, parsePgnGames } from '../chess/pgn';
import type { EngineEval } from '../types';
import type { Level } from '../level/rating';
import { attemptAt, judgeAttempt, type GradedGame } from './judge';

const ev = (cpWhite: number, pv = 'e2e4'): EngineEval => ({ engine: 'stockfish', version: '19', limits: {}, multipv: 1, depth: 20, lines: [{ rank: 1, cpWhite, pvUci: [pv] }] });

function graded(moves: string, rating: number, evals: EngineEval[], fen?: string): GradedGame {
  const pgn = `[WhiteElo "${rating}"]\n[BlackElo "${rating}"]\n${fen ? `[SetUp "1"]\n[FEN "${fen}"]\n` : ''}\n${moves} *`;
  const { game, plies } = buildGame(parsePgnGames(pgn)[0]!, { source: 'pgn', pgn });
  return { game, plies, evals, moves: plies.map(() => ({ loss: 0 })), level: 'auto' };
}

describe('judging a retried move', () => {
  it('uses the player’s rating, as the review does', () => {
    // 0.3 pawns below the best move: Good for a strong player, Excellent at 550.
    const at = (rating: number, level: Level = 'auto') => {
      const g = { ...graded('1. a3', rating, [ev(30), ev(0)]), level };
      return judgeAttempt(g, 0, attemptAt(g, 0, 'd2d3')!, ev(0));
    };
    expect(at(550)).toMatchObject({ cls: 'excellent', correct: true });
    expect(at(2200)).toMatchObject({ cls: 'good', correct: false });
    expect(at(550, 'strict')).toMatchObject({ cls: 'good', correct: false });
  });

  it('lets the tablebase decide', () => {
    const fen = '8/4k3/5PKp/4P2P/8/8/8/4r3 b - - 0 49';
    const g = graded('49... Kd7', 1500, [ev(-600, 'e7e6'), ev(-300)], fen);
    const a = attemptAt(g, 0, 'e7f8')!;
    expect(judgeAttempt(g, 0, a, ev(-300)).correct).toBe(false);
    expect(judgeAttempt(g, 0, a, ev(-300), { before: { category: 'win' }, after: { category: 'loss' } }).correct).toBe(true);
    expect(judgeAttempt(g, 0, a, ev(-600), { before: { category: 'win' }, after: { category: 'draw' } }).correct).toBe(false);
  });

  it('knows under-promotion, castling notation and illegal moves', () => {
    const g = graded('1. Kd2', 1500, [ev(500), ev(500)], '7k/P7/8/8/8/8/8/R3K3 w Q - 0 1');
    expect(attemptAt(g, 0, 'a7a8n')).toMatchObject({ san: 'a8=N', promotion: true });
    expect(attemptAt(g, 0, 'e1a1')).toMatchObject({ san: 'O-O-O', uci: 'e1c1' });
    expect(attemptAt(g, 0, 'e1e5')).toBeUndefined();
  });

  it('sees that a move would repeat the position a third time', () => {
    const g = graded('1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 a6', 1500, Array.from({ length: 9 }, () => ev(0)));
    expect(attemptAt(g, 7, 'f6g8')!.position.drawn).toBe('repetition');
  });
});
