import { describe, expect, it } from 'vitest';
import type { EngineEval, EngineLine } from '../types';
import { passTurn } from '../pipeline/passes/threatcheck';
import { directThreat, findReasons, keptCaptures, pieceTakenInLine, type ReasonInput } from './reasons';

// Positions and engine lines (Stockfish, 1M nodes) from real chess.com games.

const ev = (...lines: Omit<EngineLine, 'rank'>[]): EngineEval => ({
  engine: 'stockfish',
  version: 'test',
  limits: { nodes: 1_000_000 },
  multipv: lines.length,
  depth: 20,
  lines: lines.map((l, i) => ({ ...l, rank: i + 1 })),
});

const at = (i: Omit<ReasonInput, 'hasBetter'> & { hasBetter?: boolean }) => findReasons({ hasBetter: true, ...i });

describe('reasons an error went wrong', () => {
  it('names a threat the move ignored, and what the better move does about it', () => {
    // 15...a5: Qf3 has just attacked d5 a second time; a5 leaves it, Qxd5+ takes it.
    const r = at({
      fenBefore: 'r2q1rk1/p1p1b2p/5pp1/3pp3/6P1/2NP1Q1P/PPP2P2/R4RK1 b - - 1 15',
      fenAfter: 'r2q1rk1/2p1b2p/5pp1/p2pp3/6P1/2NP1Q1P/PPP2P2/R4RK1 w - - 0 16',
      uci: 'a7a5',
      prev: { fenBefore: 'r2q1rk1/p1p1b2p/5pp1/3pp3/6P1/2NP3P/PPP2P2/R2Q1RK1 w - - 0 15', uci: 'd1f3', san: 'Qf3' },
      bestPv: ['c7c6', 'a1e1', 'd8c7', 'c3e2', 'f6f5', 'f3g2', 'a8b8', 'b2b3'],
      replyPv: ['f3d5', 'g8g7', 'a1e1', 'a8b8', 'd5d8', 'f8d8', 'c3d1', 'e7c5'],
    });
    expect(r.ignoredThreat).toEqual({ piece: { role: 'pawn', square: 'd5', color: 'b' }, bySan: 'Qf3', direct: true, replySan: 'Qxd5+' });
    expect(r.loose).toBeUndefined();
    expect(r.betterDoes).toEqual({ kind: 'protects', piece: { role: 'pawn', square: 'd5', color: 'b' } });
  });

  it('sees a line opened to the king and the pin that uses it', () => {
    // 6.d3: the pawn leaves d2, and Bb4 pins the queen on c3 to the king.
    const r = at({
      fenBefore: 'r1bq1rk1/ppppbppp/2n2n2/8/2B1P3/2Q5/PPPP1PPP/RNB1K1NR w KQ - 5 6',
      fenAfter: 'r1bq1rk1/ppppbppp/2n2n2/8/2B1P3/2QP4/PPP2PPP/RNB1K1NR b KQ - 0 6',
      uci: 'd2d3',
      bestPv: ['c4d5', 'f6d5', 'e4d5', 'e7f6', 'c3g3', 'f6h4', 'g3f4', 'f8e8'],
      replyPv: ['e7b4', 'c1g5', 'h7h6', 'h2h4', 'd7d5', 'c4d5', 'h6g5', 'h4g5'],
    });
    expect(r.opensLine).toEqual({
      line: 'diagonal',
      moved: { role: 'pawn', square: 'd2', color: 'w' },
      replySan: 'Bb4',
      pinned: { role: 'queen', square: 'c3', color: 'w' },
      check: false,
    });
  });

  it('sees a defender taken away', () => {
    // 32...Rf3: the rook on f2 stopped guarding c2, and the king takes it.
    const r = at({
      fenBefore: '3R4/pp4pk/n6p/8/1P2P1P1/1K1N3P/P1r2r2/1R6 b - - 6 32',
      fenAfter: '3R4/pp4pk/n6p/8/1P2P1P1/1K1N1r1P/P1r5/1R6 w - - 7 33',
      uci: 'f2f3',
      bestPv: ['c2d2', 'd3f2', 'd2d8', 'b1d1', 'd8f8', 'f2d3', 'f8f3', 'b3c4'],
      replyPv: ['b3c2', 'a6c7', 'd8d7', 'c7e6', 'b1h1', 'f3e3', 'd3c5', 'e3e2'],
    });
    expect(r.loose).toEqual({ piece: { role: 'rook', square: 'c2', color: 'b' }, cause: 'defender', replySan: 'Kxc2' });
    expect(r.betterDoes).toEqual({ kind: 'moves', piece: { role: 'rook', square: 'c2', color: 'b' } });
  });

  it('names what the better move attacks, and stays quiet about a pawn lost either way', () => {
    // 27.Kc3: Ke3 attacks the undefended rook on f2. The a2 pawn falls in both lines, so it isn't the reason.
    const r = at({
      fenBefore: 'r5k1/pp1R2p1/n6p/4N3/1P2P1P1/1b1B3P/P2K1r2/1R6 w - - 7 27',
      fenAfter: 'r5k1/pp1R2p1/n6p/4N3/1P2P1P1/1bKB3P/P4r2/1R6 b - - 8 27',
      uci: 'd2c3',
      bestPv: ['d2e3', 'b3a2', 'e3f2', 'a2b1', 'd3b1', 'a6b4', 'd7b7', 'a7a5'],
      replyPv: ['b3a2', 'd3c4', 'a2c4', 'e5c4', 'a8c8', 'c3d4', 'a6b8', 'd7b7'],
    });
    expect(r.missedWin?.attacks).toEqual({ piece: { role: 'rook', square: 'f2', color: 'b' }, undefended: true });
    expect(r.ignoredThreat).toBeUndefined();
    expect(r.loose).toBeUndefined();
    expect(pieceTakenInLine('r5k1/pp1R2p1/n6p/4N3/1P2P1P1/1b1B3P/P2K1r2/1R6 w - - 7 27', ['d2e3', 'b3a2'], 8)).toBe(true);
  });

  it('never names a piece that is taken back', () => {
    // 6.O-O missed exd5: the d5 pawn is retaken, and the pawn actually won is on e5. Say "a pawn".
    const fen = 'r2qkb1r/ppp2ppp/2n2n2/3pp3/4P1b1/2NP1N2/PPP1BPPP/R1BQK2R w KQkq - 0 6';
    const r = at({
      fenBefore: fen,
      fenAfter: 'r2qkb1r/ppp2ppp/2n2n2/3pp3/4P1b1/2NP1N2/PPP1BPPP/R1BQ1RK1 b kq - 1 6',
      uci: 'e1g1',
      bestPv: ['e4d5', 'f6d5', 'f3e5', 'g4e2', 'd1e2', 'd5c3', 'b2c3', 'c6e5'],
      replyPv: ['d5d4', 'c3b1', 'a7a5', 'b1d2', 'g4e6', 'c2c3', 'f8c5', 'c3d4'],
    });
    expect(r.missedWin).toEqual({ net: 1 });
    expect(keptCaptures(fen, ['e4d5', 'f6d5', 'f3e5', 'g4e2', 'd1e2', 'd5c3', 'b2c3', 'c6e5'], 8, 'white')).toEqual([]);
  });

  it('quotes a line that shows the capture, and only says "covers" when the reply still means the same', () => {
    // 33.Kd4: Nf5+ Kd5 Nxg3 wins a pawn; Be4 would have covered f5.
    const kd4 = at({
      fenBefore: '6k1/pB4pp/1p6/8/2P5/2K1n1PP/8/8 w - - 3 33',
      fenAfter: '6k1/pB4pp/1p6/8/2PK4/4n1PP/8/8 b - - 4 33',
      uci: 'c3d4',
      bestPv: ['b7e4', 'g7g6', 'g3g4', 'e3d1', 'c3d2', 'd1b2', 'd2c3', 'b2a4'],
      replyPv: ['e3f5', 'd4d5', 'f5g3', 'd5c6', 'g8f7', 'b7c8', 'f7e7', 'c6b7'],
    });
    expect(kd4.lineLoss).toEqual({ net: 1, lineSan: ['Nf5+', 'Kd5', 'Nxg3'] });
    expect(kd4.betterDoes).toEqual({ kind: 'covers', square: 'f5' });
    // 8...b5: after Nxd4 there is no pawn on b5, so covering b5 would mean nothing.
    const b5 = at({
      fenBefore: 'r2qkb1r/ppp2ppp/2np1n2/7b/2BNP3/2N1BP2/PPP3PP/R2QK2R b KQkq - 2 8',
      fenAfter: 'r2qkb1r/p1p2ppp/2np1n2/1p5b/2BNP3/2N1BP2/PPP3PP/R2QK2R w KQkq - 0 9',
      uci: 'b7b5',
      bestPv: ['c6d4', 'd1d4', 'c7c6', 'g2g4', 'h5g6', 'h2h4', 'h7h5', 'g4g5'],
      replyPv: ['c4b5', 'f6d7', 'd4c6', 'd8c8', 'c3d5', 'f7f6', 'c6a7'],
    });
    expect(b5.loose).toMatchObject({ piece: { role: 'pawn', square: 'b5' }, cause: 'moved', replySan: 'Bxb5' });
    expect(b5.betterDoes).toBeUndefined();
  });

  it('reads the threat check: a mate threat, by its first move', () => {
    // 22.d3 Bf3: with a free move, Black mates (Rh5 and Rh1#).
    const fenAfterReply = 'r5k1/ppp2ppp/1b6/1P2r3/2BpP3/B2P1bP1/P4P2/R3R1K1 w - - 1 23';
    const probeFen = passTurn(fenAfterReply)!;
    expect(probeFen).toBe('r5k1/ppp2ppp/1b6/1P2r3/2BpP3/B2P1bP1/P4P2/R3R1K1 b - - 1 23');
    const r = at({
      fenBefore: 'r5k1/ppp2ppp/1b6/1P2r3/2BpP1b1/B5P1/P2P1P2/R3R1K1 w - - 4 22',
      fenAfter: 'r5k1/ppp2ppp/1b6/1P2r3/2BpP1b1/B2P2P1/P4P2/R3R1K1 b - - 0 22',
      uci: 'd2d3',
      bestPv: ['f2f4', 'e5h5', 'a3b4', 'd4d3', 'g1g2'],
      replyPv: ['g4f3', 'g3g4', 'h7h5', 'g4g5', 'e5g5'],
      probe: { fen: probeFen, eval: ev({ mateWhite: -3, pvUci: ['e5h5', 'c4f7', 'g8f7', 'e4e5', 'h5h1'] }) },
    });
    expect(r.threat).toEqual({ replySan: 'Bf3', lineSan: ['Rh5', 'Bxf7+', 'Kxf7', 'e5', 'Rh1#'], mateIn: 3 });
  });

  it('names the direct threat, not an in-between move, and a queen won for a knight', () => {
    // After 4.g4 Nd4: Stockfish's top line starts 5...d5, but Nxf3+ is as good and is the threat.
    const fen = 'r1bqkb1r/pppp1ppp/5n2/4p3/2BnP1P1/5Q2/PPPP1P1P/RNB1K1NR b KQkq - 1 5';
    const probe = ev({ cpWhite: -894, pvUci: ['d7d5', 'e4d5', 'd4f3'] }, { cpWhite: -893, pvUci: ['d4f3', 'g1f3', 'd7d5'] }, { cpWhite: -799, pvUci: ['d4c2', 'e1d1'] });
    expect(directThreat(fen, probe)?.pvUci[0]).toBe('d4f3');
    expect(keptCaptures(fen, ['d4f3', 'g1f3', 'd7d5'], 8, 'black')).toEqual([{ piece: { role: 'queen', square: 'f3', color: 'w' }, ply: 0, value: 6, forRole: 'knight' }]);
    // A quiet move far better than any capture stays the threat.
    expect(directThreat(fen, ev({ cpWhite: -900, pvUci: ['d7d5'] }, { cpWhite: -500, pvUci: ['d4f3'] }))?.pvUci[0]).toBe('d7d5');
  });

  it('never passes the turn while in check', () => {
    expect(passTurn('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3')).toBeUndefined();
  });
});

describe('trapped pieces', () => {
  it('needs every way out to lose it, and every search to take it', () => {
    // The Noah's Ark trap: Kd1 lets ...c4 come. The bishop's squares a4, c4 and those behind pawns are all covered.
    const before = 'r2qkbnr/3b1ppp/p2p4/1ppQ4/4P3/1B6/PPP2PPP/RNB1K2R w KQkq - 3 11';
    const r = at({
      fenBefore: before,
      fenAfter: 'r2qkbnr/3b1ppp/p2p4/1ppQ4/4P3/1B6/PPP2PPP/RNBK3R b kq - 4 11',
      uci: 'e1d1',
      bestPv: ['b3d1', 'c5c4', 'b1c3', 'g8f6', 'd5d2', 'f8e7', 'e1g1', 'e8g8'],
      bestLines: [['b3d1', 'g8f6', 'd5d3', 'f8e7', 'e1g1', 'e8g8', 'b1c3', 'c5c4']],
      replyPv: ['c5c4', 'b1c3', 'c4b3', 'a2b3', 'g8f6', 'd5d3', 'f8e7', 'h1e1'],
      replyLines: [['c5c4', 'h1e1', 'c4b3', 'a2b3', 'g8f6', 'd5d4', 'f8e7', 'b1c3']],
    });
    expect(r.trapped).toEqual({ piece: { role: 'bishop', square: 'b3', color: 'w' }, bySan: 'c4', missed: false });
  });
});
