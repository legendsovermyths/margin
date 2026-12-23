import { describe, expect, it } from 'vitest';
import { buildGame, parsePgnGames } from '../chess/pgn';
import type { GameResult } from '../types';
import { settledEval } from './jobs';
import { evalKey, gamePositions } from './requests';

const positions = (moves: string, result: GameResult = '*', fen?: string) => {
  const pgn = `[Result "${result}"]\n${fen ? `[SetUp "1"]\n[FEN "${fen}"]\n` : ''}\n${moves} ${result}`;
  const { game, plies } = buildGame(parsePgnGames(pgn)[0]!, { source: 'pgn', pgn });
  return gamePositions(game.initialFen, plies, game.result);
};
const SHUFFLE = '1. e4 e5 2. Nf3 Nf6 3. Ng1 Ng8 4. Nf3 Nf6';

describe('positions for the engine', () => {
  it('keeps the 50-move counter in the key', () => {
    const at = (n: number) => `8/8/8/4k3/8/3K4/3R4/8 w - - ${n} 80`;
    expect(evalKey(at(0))).not.toBe(evalKey(at(90)));
    // The move number doesn't change an evaluation.
    expect(evalKey('8/8/8/4k3/8/3K4/3R4/8 w - - 5 80')).toBe(evalKey('8/8/8/4k3/8/3K4/3R4/8 w - - 5 12'));
  });

  it('sends the moves only once a position has occurred twice', () => {
    const ps = positions(SHUFFLE);
    // After 3...Ng8 the position after 1...e5 stands for the second time.
    expect(ps.slice(0, 6).every((p) => p.position === undefined)).toBe(true);
    expect(ps[6]!.position).toBe('fen rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2 moves g1f3 g8f6 f3g1 f6g8');
    expect(ps[6]!.fenKey).not.toBe(evalKey(ps[6]!.fen));
  });

  it('forgets repetitions after a capture or pawn move', () => {
    const ps = positions(`${SHUFFLE} 5. d4`);
    expect(ps.at(-1)!.position).toBeUndefined();
    expect(ps.at(-1)!.fenKey).toBe(evalKey(ps.at(-1)!.fen));
  });

  it('scores a game drawn by threefold repetition as a draw at its last position', () => {
    const last = positions(`${SHUFFLE} 5. Ng1 Ng8`, '1/2-1/2').at(-1)!;
    expect(last.drawn).toBe('repetition');
    expect(settledEval(last)).toMatchObject({ terminal: 'repetition', lines: [{ cpWhite: 0 }] });
  });

  it('does not cut a game short that carried on past a repetition, or that someone won', () => {
    expect(positions(`${SHUFFLE} 5. Ng1 Ng8 6. d4`, '1/2-1/2').some((p) => p.drawn)).toBe(false);
    expect(positions(`${SHUFFLE} 5. Ng1 Ng8`, '1-0').at(-1)!.drawn).toBeUndefined();
  });

  it('recognises the 50-move rule', () => {
    const last = positions('80. Rd1', '1/2-1/2', '8/8/8/4k3/8/3K4/3R4/8 w - - 99 80').at(-1)!;
    expect(last.drawn).toBe('fifty-moves');
  });
});
