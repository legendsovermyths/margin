import { describe, expect, it } from 'vitest';
import { composeBubble } from '../explain/bubble';
import { buildFacts } from '../explain/facts';
import { findReasons } from '../explain/reasons';
import { validateBubble } from '../explain/validate';
import { legalMoveCount, legalMoveFromUci, fenOf, positionFromFen, sanOfUci } from '../chess/position';
import type { EngineEval, EngineLine, TablebaseCategory } from '../types';
import { curveForRating } from '../maths/winprob';
import { drawnEval, terminalEval } from '../uci/terminal';
import { classifyMove, isError, type ClassifyInput } from './classify';

// Positions and engine lines (Stockfish 19, 1M nodes) from real games that the review got wrong.

const ev = (...lines: Omit<EngineLine, 'rank'>[]): EngineEval => ({
  engine: 'stockfish',
  version: '19',
  limits: { nodes: 1_000_000 },
  multipv: lines.length,
  depth: 20,
  lines: lines.map((l, i) => ({ ...l, rank: i + 1 })),
});
const line = (cpWhite: number, pv: string) => ({ cpWhite, pvUci: pv.split(' ') });

function grade(fen: string, uci: string, before: EngineEval, after: EngineEval | undefined, extra: Partial<ClassifyInput> = {}) {
  const pos = positionFromFen(fen);
  const n = legalMoveCount(pos);
  pos.play(legalMoveFromUci(pos, uci)!);
  const fenAfter = fenOf(pos);
  const afterEval = after ?? terminalEval(fenAfter)!;
  const color = fen.split(' ')[1] as 'w' | 'b';
  const c = classifyMove({ color, uci, fenBefore: fen, legalMoveCount: n, inBook: false, isPromotion: uci.length > 4, before, after: afterEval, ...extra });
  const facts = buildFacts({
    ply: 0,
    moveNumber: 1,
    color,
    san: sanOfUci(fen, uci)!,
    uci,
    fenBefore: fen,
    fenAfter,
    before,
    after: afterEval,
    classification: c,
    motifsPlayed: [],
    motifsMissed: [],
    threats: [],
    phase: 'middlegame',
    tablebase: extra.tablebase,
  });
  const { sentence } = composeBubble(facts, { perspective: 'you' });
  expect(validateBubble(sentence, facts, 'you'), sentence).toEqual({ ok: true });
  return { ...c, sentence };
}

describe('draws the board alone does not show', () => {
  const fen = '6k1/5ppp/8/8/8/7P/5PP1/R5K1 w - - 6 10';
  const before = ev(line(700, 'a1a7 g8f8'), line(690, 'g1f1 g8f8'));

  it('repeating into a draw from a winning position is an error, and says so', () => {
    const m = grade(fen, 'a1b1', before, drawnEval('repetition'));
    expect(m.cls).toBe('blunder');
    expect(m.sentence).toMatch(/^This brings the same position up for the third time, so the game is a draw\. Better was Ra7/);
  });
  it('is not a Miss, even after an opponent error', () => {
    const prev = { uci: 'h7h6', isCapture: false, loss: 0.3, before: ev(line(0, 'h7h6')) };
    expect(grade(fen, 'a1b1', before, drawnEval('repetition'), { prev }).cls).not.toBe('miss');
  });
  it('saving a lost game by repetition is the best move', () => {
    const m = grade(fen, 'a1b1', ev(line(0, 'a1b1'), line(-600, 'g1f1')), drawnEval('repetition'));
    expect(m.cls).not.toSatisfy(isError);
    expect(m.sentence).toBe('This brings the same position up for the third time, so the game is a draw.');
  });
  it('explains stalemate', () => {
    const m = grade('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', 'f1f7', ev({ mateWhite: 1, pvUci: ['f1f8'] }), undefined);
    expect(m.cls).toBe('miss');
    expect(m.sentence).toMatch(/^This is stalemate/);
  });
});

describe('the tablebase decides endgame grades', () => {
  const tb = (before: TablebaseCategory, after: TablebaseCategory) => ({ tablebase: { before, after } });

  it('a move that keeps a lost position lost is not an error', () => {
    const fen = '4r3/3nPb2/3k1P2/5K2/8/8/8/8 w - - 5 50';
    const args = [fen, 'f5g5', ev(line(-750, 'f5f4 d7f6')), ev({ mateWhite: -8, pvUci: ['d7e5'] })] as const;
    expect(grade(...args).cls).toSatisfy(isError);
    const m = grade(...args, tb('loss', 'loss'));
    expect(m.cls).toBe('good');
    expect(m.sentence).toBe('The tablebase confirms this was already lost, whatever was played.');
  });
  it('a move that keeps the win is not an error', () => {
    const fen = '8/4k3/5PKp/4P2P/8/8/8/4r3 b - - 0 49';
    const m = grade(fen, 'e7f8', ev(line(-570, 'e7e6')), ev(line(-420, 'f6f7')), { tablebase: { before: 'win', after: 'win' } });
    expect(m.cls).toBe('excellent');
    expect(m.sentence).toBe('The tablebase confirms this is still a win.');
  });
  it('throwing away the win is at least a Mistake, whatever the engine thought', () => {
    const m = grade('8/4k3/5PKp/4P2P/8/8/8/4r3 b - - 0 49', 'e7f8', ev(line(-200, 'e7e6')), ev(line(-190, 'f6f7')), tb('win', 'draw'));
    expect(m.cls).toBe('mistake');
  });
  it('an unknown result changes nothing', () => {
    const fen = '8/4k3/5PKp/4P2P/8/8/8/4r3 b - - 0 49';
    expect(grade(fen, 'e7f8', ev(line(-570, 'e7e6 g6h6 e1e5 h6g6')), ev(line(0, 'f6f7')), tb('unknown', 'draw')).cls).toBe('blunder');
  });
});

describe('fair trades are not losses', () => {
  it('a knight taken and the bishop taken back', () => {
    // 7.Bxf6 Qxf6 was explained as "After this, Qxf6 wins material".
    const r = findReasons({
      fenBefore: 'r1bq1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P3/2NP1N2/PPP2PPP/R2QK2R w KQ - 2 7',
      fenAfter: 'r1bq1rk1/ppp2ppp/2np1B2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R2QK2R b KQ - 0 7',
      uci: 'g5f6',
      bestPv: 'c3d5 c8e6 d5f6 g7f6 g5h6 f8e8 f3h4 g8h8'.split(' '),
      replyPv: 'd8f6 c3d5 f6d8 c2c3 c6a5 b2b4 a5c4 b4c5'.split(' '),
      hasBetter: true,
    });
    expect(r.lineLoss).toBeUndefined();
    expect(r.loose).toBeUndefined();
  });
  it('a bishop given for a knight, when the best move would have won more', () => {
    // 10...Bxf3 Qxf3 was explained as "takes the knight, but Qxf3 wins the bishop for it".
    const r = findReasons({
      fenBefore: 'r4rk1/ppN2ppp/2np3q/2b1p3/2B1P1b1/3P1N2/PPP2PPP/R2Q1RK1 b - - 0 10',
      fenAfter: 'r4rk1/ppN2ppp/2np3q/2b1p3/2B1P3/3P1b2/PPP2PPP/R2Q1RK1 w - - 0 11',
      uci: 'g4f3',
      bestPv: 'c6d4 c7d5 g4f3 g2f3 h6h3 d5e3 c5b6 c2c3'.split(' '),
      replyPv: 'd1f3 a8c8 c7d5 c6d4 f3d1 b7b5 c2c3 b5c4'.split(' '),
      hasBetter: true,
    });
    expect(r.loose).toBeUndefined();
  });
});

describe("the engine's top move", () => {
  it('is only claimed for the move the engine chose', () => {
    // 16.Nf5 is as good as Bc4, the engine's choice.
    const fen = 'r4rk1/ppp2ppp/1bn5/4p3/1P1pP1bN/2PB2P1/P2P1P2/R1B1R1K1 w - - 0 16';
    const m = grade(fen, 'h4f5', ev(line(-88, 'd3c4 a8d8')), ev(line(-88, 'f8e8')));
    expect(m.cls).toBe('best');
    expect(m.sentence).toBe("Just as strong as Bc4, the engine's choice.");
    const top = grade(fen, 'd3c4', ev(line(-88, 'd3c4 a8d8')), ev(line(-88, 'a8d8')));
    expect(top.sentence).not.toMatch(/strong|engine/);
  });
});

describe('false Brilliants', () => {
  it('the rook was lost whatever was played', () => {
    // 23.Kh2: every good move lets Rxg7 happen.
    const m = grade(
      '2k3r1/ppp2pBp/8/8/3rB3/P2P3P/5P2/3R1RK1 w - - 3 23',
      'g1h2',
      ev(line(595, 'g1h2 g8g7 f1g1 g7g1 d1g1 c8d7'), line(585, 'f2f4 g8g7 g1f2 d4a4 f1g1 g7g1'), line(553, 'f1e1 g8g7 g1h2 c7c6 e1e3 c8d7')),
      ev(line(611, 'g8g7 f1g1 g7g1 d1g1 c8d7 e4h7')),
    );
    expect(m.cls).not.toBe('brilliant');
  });
  it('a knight given up two moves later is not this move’s sacrifice', () => {
    // 9...exd4 is a pawn trade; the knight sacrifice on e4 comes afterwards and is won back by a fork.
    const m = grade(
      'r2q1rk1/ppp2ppp/2np1n2/4p3/2BPP1b1/2N1PN2/PPP3PP/R2Q1RK1 b - - 0 9',
      'e5d4',
      ev(line(-17, 'e5d4 e3d4 f6e4 c3e4 d6d5 e4f2 g4f3 d1f3 d5c4'), line(-13, 'g4h5 d1d3 h5g6'), line(0, 'f8e8 a2a3 g4h5')),
      ev(line(-19, 'e3d4 f6e4 c3e4 d6d5 c4d3 d5e4 d3e4 g4f3')),
    );
    expect(m.cls).not.toBe('brilliant');
  });
  it('a piece only a pinned pawn attacks is not offered', () => {
    // 21...Nf4: the g3 pawn is pinned to the king, so nothing can take the knight.
    const m = grade(
      '1k3r1r/pppB1pp1/6np/4p1q1/P1P1P3/6P1/2P1QP2/3RR1K1 b - - 0 21',
      'g6f4',
      ev(line(-35, 'g6f4 e2g4 g5g4 d7g4 f4e6 g4e6 f7e6 d1d7'), line(0, 'h6h5 d1b1 g6f4 b1b7 b8b7'), line(82, 'g5f6 c4c5 g6e7 e2b5')),
      ev(line(-40, 'e2g4 g5g4 d7g4 f4e6 d1d5 f8e8')),
    );
    expect(m.cls).toBe('best');
    expect(m.sentence).not.toMatch(/sacrific/);
  });
  it('a real queen sacrifice still is one', () => {
    const m = grade(
      '2rq1r1k/2p4p/1pB2bp1/2nb1p2/p4B2/P3P2P/1PQ2PP1/2RR2K1 b - - 0 21',
      'd5c6',
      ev(line(-502, 'd5c6 d1d8 f8d8 c2e2 c6d5'), line(-3, 'g6g5 d1d5 d8e7'), line(23, 'f6g7 d1d5 d8f6')),
      ev(line(-495, 'd1d8 f8d8 c1d1 c6d5')),
    );
    expect(m.cls).toBe('brilliant');
  });
});

describe('a costly move is not good at any rating', () => {
  const fen = '6k1/2p5/1p4pp/p1nbP3/6P1/6K1/2N4P/4R3 b - - 2 29';
  const before = ev(line(-101, 'a5a4 h2h4 b6b5 e1b1 c5e4 g3f4'), line(-94, 'g8f8 h2h4 a5a4'), line(-90, 'g8f7 h2h4 b6b5'));
  const after = ev(line(-11, 'g3f4 e4c5 f4e3 g8f7 c2d4 f7e7'));
  it('29...Ne4+ gives the advantage away, so it is an inaccuracy at 625 too', () => {
    const duel = ev(line(-76, 'a5a4 h2h4 b6b5'), line(-11, 'c5e4 g3f4 e4c5 f4e3'));
    expect(grade(fen, 'c5e4', before, after, { duel, curve: curveForRating(1097) }).cls).toBe('inaccuracy');
  });
  it('unless the second search sees little difference', () => {
    const duel = ev(line(-30, 'a5a4 h2h4 b6b5'), line(-11, 'c5e4 g3f4 e4c5 f4e3'));
    expect(grade(fen, 'c5e4', before, after, { duel, curve: curveForRating(1097) }).cls).not.toSatisfy(isError);
  });
});

describe('getting mated sooner than necessary', () => {
  const fen = '1k2B2r/ppp2pp1/8/4p1Qp/P1P1P3/6Pn/2P2P1K/3RR3 b - - 2 25';
  const mate = (mateWhite: number, pv: string) => ({ mateWhite, pvUci: pv.split(' ') });
  const before = ev(mate(6, 'a7a6 g5d8 b8a7 d8c7 h8e8 d1d7 e8b8 e1b1'), mate(5, 'a7a5 g5d8 b8a7'), mate(4, 'b7b6 g5d8 b8b7'));
  const after = ev(mate(1, 'd1d8'));

  it('taking the queen into a mate in one is a mistake', () => {
    const m = grade(fen, 'h3g5', before, after);
    expect(m.cls).toBe('mistake');
    expect(m.sentence).toBe('You take the queen, but this allows Rd8#. The mate was coming, but a6 puts it off for longer.');
  });
  it('unless a second search says the other move is mated as soon', () => {
    const duel = ev(mate(2, 'a7a6 g5d8 b8a7 d8c7'), mate(1, 'h3g5 d1d8'));
    expect(grade(fen, 'h3g5', before, after, { duel }).cls).not.toSatisfy(isError);
  });
  it('is a mistake too when only the second search sees that the rest is mated', () => {
    const duel = ev(mate(6, 'a7a6 g5d8 b8a7 d8c7'), mate(1, 'h3g5 d1d8'));
    const m = grade(fen, 'h3g5', ev(line(1500, 'a7a6 g5d8 b8a7 d8c7')), after, { duel });
    expect(m).toMatchObject({ cls: 'mistake', hastensMate: { from: 6, to: 1 } });
    expect(m.sentence).toMatch(/puts it off for longer/);
  });
  it('is a mistake even where the tablebase says it was lost', () => {
    expect(grade(fen, 'h3g5', before, after, { tablebase: { before: 'loss', after: 'loss' } }).cls).toBe('mistake');
  });
  it('is not an error a little sooner, and long mates are not compared', () => {
    expect(grade(fen, 'b7b6', before, ev(mate(3, 'g5d8 b8b7'))).cls).toBe('good');
    expect(grade(fen, 'b7b6', before, ev(mate(4, 'g5d8 b8b7')))).not.toHaveProperty('hastensMate');
  });
  it('allowing mate in one is a mistake however bad it was', () => {
    expect(grade(fen, 'h3g5', ev(line(1500, 'a7a6 g5d8 b8a7')), after).cls).toBe('mistake');
  });
  it('the longest defence is the best move', () => {
    expect(grade(fen, 'a7a6', before, ev(mate(6, 'g5d8 b8a7'))).cls).toBe('best');
  });
});

describe('Miss needs something concrete', () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const prev = { uci: 'e7e5', isCapture: false, loss: 0.2, before: ev(line(-150, 'e7e5')) };

  it('a slightly better position passed up is not a Miss', () => {
    // From worse back to a little better: 36% → 56%, and nothing was won.
    const m = grade(START, 'a2a3', ev(line(65, 'e2e4 e7e5')), ev(line(-60, 'e7e5')), { prev });
    expect(m.cls).toBe('mistake');
  });
  it('a winning position passed up is', () => {
    const m = grade(START, 'a2a3', ev(line(300, 'e2e4 e7e5')), ev(line(0, 'e7e5')), { prev: { ...prev, before: ev(line(0, 'e7e5')) } });
    expect(m.cls).toBe('miss');
  });
  it('a slower mate is a note, unless it was mate in one', () => {
    const slower = (n: number) => grade(START, 'a2a3', ev({ mateWhite: n, pvUci: ['e2e4'] }), ev({ mateWhite: 4, pvUci: ['e7e5'] }));
    expect(slower(2)).toMatchObject({ cls: 'excellent', sentence: 'e4 was mate in 2; this still mates, but in 5.' });
    expect(slower(1).cls).toBe('miss');
  });
});
