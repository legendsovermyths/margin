import { describe, expect, it } from 'vitest';
import type { Phase } from '../phase/divider';
import { contrasts } from './contrast';
import { findReasons } from './reasons';

const L = (...xs: string[]) => xs.map((x) => x.split(' '));
const at = (fenBefore: string, played: string[][], best: string[][], phase: Phase = 'endgame') => contrasts({ fenBefore, played, best, phase });
const kinds = (c: ReturnType<typeof contrasts>) => ({ harms: c.harms.map((h) => h.kind), gains: c.gains.map((g) => g.kind) });

// One game, four moves in a row, reported because the review called them all good. Lines: Stockfish 19, 1M and 2M nodes.
describe('what separates a move from the better one', () => {
  it('a check that brings their king to its pawn', () => {
    const c = at(
      '6k1/2p5/1p4pp/p1nbP3/6P1/6K1/2N4P/4R3 b - - 2 29',
      L('c5e4 g3f4 e4c5 f4e3 g8f7 c2d4 f7e7 h2h4', 'c5e4 g3f4 e4c5 f4e3 g8f7 c2d4 f7e7'),
      L('a5a4 h2h4 b6b5 e1b1 c5e4 g3f4 e4c3', 'a5a4 h2h4 b6b5 c2b4 d5c4 e1d1 c5e6'),
    );
    expect(c.harms).toEqual([{ kind: 'king-helped', square: 'f4', san: 'Kf4', how: 'supports', target: { role: 'pawn', square: 'e5', color: 'w' } }]);
  });
  it('a check that sends it past its pawn; the reply to a check is not something the better move prevents', () => {
    const c = at(
      '6k1/2p5/1p4pp/p2bP3/4nKP1/8/2N4P/4R3 b - - 4 30',
      L('g6g5 f4f5 e4c5 f5f6 g8f8 c2d4 c5e4 f6f5'),
      L('e4c5 f4e3 g8f8 e1f1 f8e7 f1f6 c5d7 f6g6', 'e4c5 f4e3 g8f7 c2d4 f7e7 h2h4 c5d7 e3d2'),
    );
    expect(c.harms).toMatchObject([{ kind: 'king-helped', square: 'f5', how: 'escorts' }]);
    expect(c.gains).toEqual([{ kind: 'guards-ahead', square: 'e6', target: { role: 'pawn', square: 'e5', color: 'w' } }]);
  });
  it('a pawn let through', () => {
    const c = at(
      '6k1/2p5/1p5p/p2bPKp1/4n1P1/8/2N4P/4R3 b - - 1 31',
      L('e4f2 e5e6 g8g7 e6e7 d5e4 f5e6 e4g6 c2d4', 'e4f2 e5e6 g8g7 e6e7 d5e4 f5e6 e4g6 c2e3'),
      L('e4c5 f5f6 g8f8 c2d4 c5e4 f6f5 e4c5 f5g6', 'e4c5 f5f6 a5a4 e1d1 d5c4 d1d4 c4e6 d4d8'),
    );
    expect(c.harms).toMatchObject([{ kind: 'pawn-runs', san: 'e6', how: 'escorts' }]);
  });

  const nd3 = '6k1/2p5/1p2P2p/p2b1Kp1/6P1/8/2N2n1P/4R3 b - - 0 32';
  const kg7 = L('g8g7 e6e7 d5e4 f5e6 e4c6 c2d4 c6e8 e1c1 f2g4 c1f1', 'g8g7 e6e7 d5e4 f5e6 e4c6 c2d4 c6e8 e1f1 f2g4 f1f8');
  const played = L('f2d3 e6e7 d5c6 e7e8r c6e8 e1e8 g8f7 e8e6', 'f2d3 e6e7 d5c6 e7e8q c6e8 e1e8 g8f7 e8h8');
  it('a pawn that costs a piece to stop', () => {
    const c = at(nd3, played, kg7);
    expect(c.harms).toMatchObject([{ kind: 'pawn-costs', san: 'e7', target: { role: 'bishop' }, piece: { square: 'e6' } }]);
    expect(c.gains).toMatchObject([{ kind: 'king-joins', how: 'off-back' }]);
  });
  it('a pawn taken five moves on, while theirs is about to queen, is not "wins a pawn"', () => {
    const r = findReasons({ fenBefore: nd3, fenAfter: '6k1/2p5/1p2P2p/p2b1Kp1/6P1/3n4/2N4P/4R3 w - - 1 33', uci: 'f2d3', bestPv: kg7[0]!, replyPv: played[0]!.slice(1), bestLines: [kg7[1]!], replyLines: [played[1]!.slice(1)], hasBetter: true });
    expect(r.missedWin).toBeUndefined();
  });

  it('needs the difference in every search, and not after the other move', () => {
    const fen = '6k1/2p5/1p5p/p2bPKp1/4n1P1/8/2N4P/4R3 b - - 1 31';
    const run = 'e4f2 e5e6 g8g7 e6e7 d5e4 f5e6';
    expect(kinds(at(fen, L(run, 'e4f2 c2e3 d5b3 e1c1 c7c5 c1b1'), L('e4c5 f5f6 g8f8 c2d4'))).harms).not.toContain('pawn-runs');
    expect(kinds(at(fen, L(run), L('b6b5 e5e6 g8g7 e6e7 d5e4 f5e6'))).harms).not.toContain('pawn-runs');
  });
  it('the opposition, and a king that stays close enough to a passed pawn', () => {
    expect(kinds(at('8/8/4k3/8/8/4K3/4P3/8 w - - 0 1', L('e3f3 e6e5 f3e3 e5d5'), L('e3e4 e6d6 e4f5 d6d5'))).gains).toContain('opposition');
    expect(kinds(at('8/8/8/5k2/P7/8/6K1/8 b - - 0 1', L('f5g5 a4a5 g5f6 a5a6'), L('f5e6 a4a5 e6d7 a5a6 d7c7 a6a7'))).gains).toContain('catches-pawn');
  });
});
