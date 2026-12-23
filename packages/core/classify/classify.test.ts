import { describe, expect, it } from 'vitest';
import type { EngineEval, EngineLine } from '../types';
import { LICHESS_CURVE, WIN_K, curveForRating, winPctFromCp } from '../maths/winprob';
import { THRESHOLDS, classifyMove, type ClassifyInput } from './classify';
import { detectSacrifice } from './sacrifice';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function ev(...lines: (Partial<EngineLine> & { pv?: string[] })[]): EngineEval {
  return {
    engine: 'stockfish',
    version: 'test',
    limits: {},
    multipv: lines.length,
    depth: 20,
    lines: lines.map((l, i) => ({ rank: i + 1, cpWhite: l.cpWhite, mateWhite: l.mateWhite, pvUci: l.pv ?? l.pvUci ?? [] })),
  };
}

/** cp (White PoV) such that White's win% equals `w`. */
function cpForWin(w: number): number {
  let lo = -1000;
  let hi = 1000;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (winPctFromCp(mid) < w) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function input(over: Partial<ClassifyInput>): ClassifyInput {
  return {
    color: 'w',
    uci: 'g1f3',
    fenBefore: START,
    legalMoveCount: 20,
    inBook: false,
    isPromotion: false,
    before: ev({ cpWhite: 0, pv: ['e2e4'] }, { cpWhite: -5, pv: ['d2d4'] }),
    after: ev({ cpWhite: 0, pv: ['e7e5'] }),
    ...over,
  };
}

/** Classify a non-top White move whose loss is exactly `loss` (expected points). */
function withLoss(loss: number) {
  const after = cpForWin(50 - loss * 100);
  return classifyMove(input({ after: ev({ cpWhite: after, pv: ['e7e5'] }) }));
}

describe('base thresholds', () => {
  it('maps loss to classes at the published boundaries', () => {
    expect(withLoss(0).cls).toBe('best');
    expect(withLoss(0.0199).cls).toBe('excellent');
    expect(withLoss(0.0201).cls).toBe('good');
    expect(withLoss(0.0499).cls).toBe('good');
    expect(withLoss(0.0501).cls).toBe('inaccuracy');
    expect(withLoss(0.0999).cls).toBe('inaccuracy');
    expect(withLoss(0.1001).cls).toBe('mistake');
    expect(withLoss(0.1999).cls).toBe('mistake');
    expect(withLoss(0.2001).cls).toBe('blunder');
  });
  it('the engine top move is Best even with noisy after-evals', () => {
    const r = classifyMove(input({ uci: 'e2e4', after: ev({ cpWhite: -20, pv: ['e7e5'] }) }));
    expect(r.cls).toBe('best');
    expect(r.isTopMove).toBe(true);
  });
  it('gains never count as loss', () => {
    expect(classifyMove(input({ after: ev({ cpWhite: 300, pv: ['e7e5'] }) })).loss).toBe(0);
  });
  it('works from Black’s point of view', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const r = classifyMove(
      input({
        color: 'b',
        uci: 'f7f6',
        fenBefore: fen,
        before: ev({ cpWhite: 30, pv: ['e7e5'] }, { cpWhite: 40, pv: ['c7c5'] }),
        after: ev({ cpWhite: 600, pv: ['d2d4'] }),
      }),
    );
    expect(r.bestWin).toBeCloseTo(100 - winPctFromCp(30));
    expect(r.cls).toBe('blunder');
  });
  it('grades on the curve it is given', () => {
    const after = cpForWin(50 - 6);
    expect(classifyMove(input({ after: ev({ cpWhite: after, pv: ['e7e5'] }) })).cls).toBe('inaccuracy');
    const r = classifyMove(input({ after: ev({ cpWhite: after, pv: ['e7e5'] }), curve: curveForRating(500) }));
    expect(r.cls).toBe('good');
    // The reported loss stays on the Lichess curve; only the grade uses the rated one.
    expect(r.loss).toBeCloseTo(0.06, 3);
    expect(r.gradeLoss).toBeLessThan(0.05);
    expect(THRESHOLDS.good).toBe(0.05);
  });
});

describe('forced and book', () => {
  it('a single legal move is Forced', () => {
    expect(classifyMove(input({ legalMoveCount: 1 })).cls).toBe('forced');
  });
  it('book positions are Book regardless of eval', () => {
    expect(classifyMove(input({ inBook: true, after: ev({ cpWhite: -400 }) })).cls).toBe('book');
  });
});

describe('mate handling', () => {
  it('a slower long mate is Excellent, not Best', () => {
    const r = classifyMove(
      input({
        before: ev({ mateWhite: 4, pv: ['e2e4'] }, { mateWhite: 6, pv: ['d2d4'] }),
        after: ev({ mateWhite: 5, pv: ['e7e5'] }),
      }),
    );
    expect(r.cls).toBe('excellent');
    expect(r.reasons.some((x) => x.startsWith('SLOWER_MATE'))).toBe(true);
  });
  it('not playing a mate in one is a Miss even if a slower mate remains', () => {
    const r = classifyMove(input({ before: ev({ mateWhite: 1, pv: ['e2e4'] }), after: ev({ mateWhite: 3, pv: ['e7e5'] }) }));
    expect(r.cls).toBe('miss');
  });
  it('not playing a mate in two while staying winning is a Miss', () => {
    const r = classifyMove(input({ before: ev({ mateWhite: 2, pv: ['e2e4'] }), after: ev({ cpWhite: 600, pv: ['e7e5'] }) }));
    expect(r.cls).toBe('miss');
  });
  it('missing a mate in one and then losing is still a Blunder', () => {
    const r = classifyMove(input({ before: ev({ mateWhite: 1, pv: ['e2e4'] }), after: ev({ mateWhite: -1, pv: ['e7e5'] }) }));
    expect(r.cls).toBe('blunder');
  });
  it('delivering checkmate is Best and scores 100%', () => {
    const r = classifyMove(
      input({
        before: ev({ mateWhite: 1, pv: ['d2d4'] }),
        after: { ...ev({ cpWhite: 100000, pv: [] }), terminal: 'checkmate' },
      }),
    );
    expect(r.cls).toBe('best');
    expect(r.afterWin).toBe(100);
    expect(r.loss).toBe(0);
  });
  it('a faster/equal-progress mate with a different move is Best', () => {
    const r = classifyMove(input({ before: ev({ mateWhite: 3, pv: ['e2e4'] }), after: ev({ mateWhite: 2, pv: ['e7e5'] }) }));
    expect(r.cls).toBe('best');
  });
  it('losing a longer forced mate while still winning is a Miss', () => {
    const r = classifyMove(input({ before: ev({ mateWhite: 3, pv: ['e2e4'] }), after: ev({ cpWhite: 900, pv: ['e7e5'] }) }));
    expect(r.cls).toBe('miss');
    expect(r.reasons.some((x) => x.startsWith('MISSED_MATE'))).toBe(true);
  });
  it('losing a long forced mate while still crushing is graded by win% alone', () => {
    const r = classifyMove(input({ before: ev({ mateWhite: 7, pv: ['e2e4'] }), after: ev({ cpWhite: 1100, pv: ['e7e5'] }) }));
    expect(['excellent', 'good']).toContain(r.cls);
  });
  it('walking into mate from a lost but unmated position is still a Blunder', () => {
    // Black is −5 but not mated; a move allowing mate in one barely changes win%.
    const r = classifyMove(
      input({ color: 'b', uci: 'e7e5', before: ev({ cpWhite: 500, pv: ['d8g5'] }), after: ev({ mateWhite: 1, pv: ['h6h7'] }) }),
    );
    expect(r.cls).toBe('blunder');
  });
  it('walking into mate when already hopeless is only an Inaccuracy', () => {
    const r = classifyMove(
      input({ color: 'b', uci: 'e7e5', before: ev({ cpWhite: 1500, pv: ['d8g5'] }), after: ev({ mateWhite: 3, pv: ['h6h7'] }) }),
    );
    expect(r.cls).toBe('inaccuracy');
  });
  it('walking into mate is a blunder', () => {
    const r = classifyMove(input({ after: ev({ mateWhite: -2, pv: ['d8h4'] }) }));
    expect(r.cls).toBe('blunder');
    expect(r.reasons).toContain('ALLOWS_MATE');
  });
});

describe('brilliant', () => {
  // Greek gift: Bxh7+ Kxh7 Ng5+ with a strong attack.
  const greek = 'rnbq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 0 7';
  const pv = ['g8h7', 'f3g5', 'h7g8', 'd1h5'];

  it('detects the sacrifice', () => {
    const s = detectSacrifice(greek, 'd3h7', pv);
    expect(s.isSacrifice).toBe(true);
    expect(s.settledNet).toBe(-2);
  });
  it('a sound sacrifice that is (near) best is Brilliant', () => {
    const r = classifyMove(
      input({
        fenBefore: greek,
        uci: 'd3h7',
        before: ev({ cpWhite: 150, pv: ['d3h7', ...pv] }, { cpWhite: 40, pv: ['c1d2'] }),
        after: ev({ cpWhite: 150, pv }),
      }),
    );
    expect(r.cls).toBe('brilliant');
  });
  it('an unsound sacrifice is not Brilliant', () => {
    const r = classifyMove(
      input({
        fenBefore: greek,
        uci: 'd3h7',
        before: ev({ cpWhite: 40, pv: ['c1d2'] }, { cpWhite: 30, pv: ['a2a3'] }),
        after: ev({ cpWhite: -250, pv }),
      }),
    );
    expect(r.cls).not.toBe('brilliant');
    expect(r.cls).toBe('blunder');
  });
  it('no Brilliant when already completely winning', () => {
    const r = classifyMove(
      input({
        fenBefore: greek,
        uci: 'd3h7',
        before: ev({ cpWhite: 1200, pv: ['d3h7', ...pv] }),
        after: ev({ cpWhite: 1200, pv }),
      }),
    );
    expect(r.cls).toBe('best');
  });
  it('an equal trade is not a sacrifice', () => {
    // Nxd5 exd5 Qxd5 style: knight takes knight, recaptured by pawn, queen recaptures.
    const fen = 'r1bqkb1r/ppp2ppp/2n5/3np3/8/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 5';
    const s = detectSacrifice(fen, 'c3d5', ['d8d5']);
    expect(s.isSacrifice).toBe(false);
  });
});

describe('great', () => {
  it('the only good move is Great', () => {
    const r = classifyMove(
      input({ uci: 'e2e4', before: ev({ cpWhite: 0, pv: ['e2e4'] }, { cpWhite: -400, pv: ['d2d4'] }), after: ev({ cpWhite: 0 }) }),
    );
    expect(r.cls).toBe('great');
  });
  it('a recapture is not Great', () => {
    const r = classifyMove(
      input({
        uci: 'e2e4',
        before: ev({ cpWhite: 0, pv: ['e2e4'] }, { cpWhite: -400, pv: ['d2d4'] }),
        after: ev({ cpWhite: 0 }),
        prev: { uci: 'd5e4', isCapture: true, loss: 0, before: ev({ cpWhite: 0 }) },
      }),
    );
    expect(r.cls).toBe('best');
  });
  it('capturing the piece that just arrived is not Great', () => {
    const r = classifyMove(
      input({
        uci: 'e2e4',
        before: ev({ cpWhite: 0, pv: ['e2e4'] }, { cpWhite: -400, pv: ['d2d4'] }),
        after: ev({ cpWhite: 0 }),
        prev: { uci: 'd5e4', isCapture: false, loss: 0, before: ev({ cpWhite: 0 }) },
      }),
    );
    expect(r.cls).toBe('best');
  });
  it('a small gap is just Best', () => {
    const r = classifyMove(input({ uci: 'e2e4', before: ev({ cpWhite: 0, pv: ['e2e4'] }, { cpWhite: -30, pv: ['d2d4'] }) }));
    expect(r.cls).toBe('best');
  });
});

describe('miss', () => {
  const prevBlunder = { uci: 'e7e5', isCapture: false, loss: 0.29, before: ev({ cpWhite: 0 }) };
  it('failing to punish an opponent error is a Miss', () => {
    const r = classifyMove(
      input({
        before: ev({ cpWhite: 500, pv: ['e2e4'] }, { cpWhite: 450, pv: ['d2d4'] }),
        after: ev({ cpWhite: 50 }),
        prev: prevBlunder,
      }),
    );
    expect(r.cls).toBe('miss');
    expect(r.miss!.opportunity).toBeCloseTo(winPctFromCp(500) - 50);
  });
  it('capturing most of the gain is not a Miss', () => {
    const r = classifyMove(
      input({ before: ev({ cpWhite: 500, pv: ['e2e4'] }, { cpWhite: 450, pv: ['d2d4'] }), after: ev({ cpWhite: 350 }), prev: prevBlunder }),
    );
    expect(r.cls).not.toBe('miss');
  });
  it('ending clearly worse than before the gift stays a Mistake/Blunder', () => {
    const r = classifyMove(
      input({ before: ev({ cpWhite: 500, pv: ['e2e4'] }, { cpWhite: 450, pv: ['d2d4'] }), after: ev({ cpWhite: -300 }), prev: prevBlunder }),
    );
    expect(r.cls).toBe('blunder');
  });
  it('throwing the game away after an opponent error is a Blunder, not a Miss', () => {
    // Opponent blundered from equal; mover then collapses to a lost position.
    const r = classifyMove(
      input({
        before: ev({ cpWhite: 700, pv: ['e2e4'] }, { cpWhite: 650, pv: ['d2d4'] }),
        after: ev({ cpWhite: -60 }),
        prev: { ...prevBlunder, before: ev({ cpWhite: 0 }) },
      }),
    );
    expect(r.cls).toBe('blunder');
  });
  it('no Miss when the opponent did not err', () => {
    const r = classifyMove(
      input({
        before: ev({ cpWhite: 500, pv: ['e2e4'] }),
        after: ev({ cpWhite: 50 }),
        prev: { ...prevBlunder, loss: 0.01, before: ev({ cpWhite: 490 }) },
      }),
    );
    expect(r.cls).toBe('blunder');
  });
});

describe('rating-aware curve', () => {
  it('is the Lichess curve from about 2200 up and flattens to half the slope at about 1080', () => {
    expect(curveForRating(undefined)).toBe(LICHESS_CURVE);
    expect(curveForRating(2400)).toBe(LICHESS_CURVE);
    expect(curveForRating(2208)).toBe(LICHESS_CURVE);
    expect(curveForRating(1500).k).toBeCloseTo(0.00253, 5);
    expect(curveForRating(400)).toEqual({ k: WIN_K * 0.5, clamp: 1500 });
  });
  it('is gentler near equality and stricter when far behind', () => {
    const rated = curveForRating(480);
    const drop = (a: number, b: number, c = LICHESS_CURVE) => winPctFromCp(a, c) - winPctFromCp(b, c);
    expect(drop(0, -100, rated)).toBeLessThan(drop(0, -100));
    expect(drop(-580, -890, rated)).toBeGreaterThan(drop(-580, -890));
  });
  it('never changes mate handling', () => {
    const r = classifyMove(
      input({ before: ev({ mateWhite: 1, pv: ['e2e4'] }), after: ev({ cpWhite: 600, pv: ['e7e5'] }), curve: curveForRating(500) }),
    );
    expect(r.cls).toBe('miss');
  });
});

describe('giving away material', () => {
  // White's knight on d4 is attacked by the e5 pawn; the evaluations say White is lost anyway.
  const KNIGHT = '4k3/8/8/4p3/3N4/8/8/4K3 w - - 0 1';
  const QUEEN = '4k3/8/8/4p3/3Q4/8/8/4K3 w - - 0 1';
  const hang = (fen: string, best: number, after: number) =>
    classifyMove(
      input({
        uci: 'e1e2',
        fenBefore: fen,
        before: ev({ cpWhite: best, pv: [fen === QUEEN ? 'd4a4' : 'd4f3', 'e5e4'] }),
        after: ev({ cpWhite: after, pv: ['e5d4', 'e2d3'] }),
      }),
    );

  it('leaving a minor piece to be taken is a Mistake even when win% barely moves', () => {
    const r = hang(KNIGHT, -900, -1200);
    expect(r.loss).toBeLessThan(THRESHOLDS.excellent);
    expect(r.material).toEqual({ played: -3, best: 0, gap: 3 });
    expect(r.cls).toBe('mistake');
    expect(r.reasons.some((x) => x.startsWith('LOSES_MATERIAL'))).toBe(true);
  });
  it('leaving the queen to be taken is a Blunder', () => {
    expect(hang(QUEEN, -800, -1500).cls).toBe('blunder');
  });
  it('needs the evaluation to drop too', () => {
    expect(hang(KNIGHT, -900, -1000).cls).not.toBe('mistake');
  });
  it('is only an Inaccuracy when the mover is still winning easily', () => {
    expect(hang(QUEEN, 1500, 1100).cls).toBe('inaccuracy');
  });
});

describe('giving away material: limits', () => {
  it('missing a chance to win material is not giving it away', () => {
    // Nxe5 wins a pawn; a quiet king move does not, but gives nothing away either.
    const fen = '4k3/8/8/4p3/8/5N2/8/4K3 w - - 0 1';
    const r = classifyMove(
      input({ uci: 'e1e2', fenBefore: fen, before: ev({ cpWhite: 900, pv: ['f3e5', 'e8e7'] }), after: ev({ cpWhite: 700, pv: ['e8e7', 'e2e3'] }) }),
    );
    expect(r.material?.gap).toBe(1);
    expect(r.reasons.some((x) => x.startsWith('LOSES_MATERIAL'))).toBe(false);
  });
  it('mates keep the Lichess curve under rating-aware grading', () => {
    const before = ev({ mateWhite: 7, pv: ['e2e4'] });
    const after = ev({ cpWhite: 900, pv: ['e7e5'] });
    const strict = classifyMove(input({ before, after }));
    const rated = classifyMove(input({ before, after, curve: curveForRating(500) }));
    expect(rated.gradeLoss).toBe(strict.loss);
    expect(rated.cls).toBe(strict.cls);
  });
});

describe('sacrifices are not "giving away material"', () => {
  // Rxh6 gives the rook for a pawn: gxh6.
  const FEN = '6k1/5pp1/7p/8/8/8/5PP1/6KR w - - 0 1';
  const sac = (best: EngineEval, after: EngineEval) => classifyMove(input({ uci: 'h1h6', fenBefore: FEN, before: best, after }));
  const LOSES = (r: ReturnType<typeof classifyMove>) => r.reasons.some((x) => x.startsWith('LOSES_MATERIAL'));

  it('when it is the engine’s best move', () => {
    const r = sac(ev({ cpWhite: 300, pv: ['h1h6', 'g7h6'] }), ev({ cpWhite: 300, pv: ['g7h6', 'g2g4'] }));
    expect(LOSES(r)).toBe(false);
    expect(r.cls).not.toMatch(/inaccuracy|mistake|blunder/);
  });
  it('when it leads to a forced mate', () => {
    const r = sac(ev({ cpWhite: 300, pv: ['g2g3', 'g8h7'] }), ev({ mateWhite: 4, pv: ['g7h6', 'g2g4'] }));
    expect(LOSES(r)).toBe(false);
    expect(r.cls).not.toMatch(/inaccuracy|mistake|blunder/);
  });
  it('when it is sound but not quite the top move', () => {
    const r = sac(ev({ cpWhite: 300, pv: ['g2g3', 'g8h7'] }), ev({ cpWhite: 220, pv: ['g7h6', 'g2g4'] }));
    expect(r.material?.played).toBeLessThanOrEqual(-4);
    expect(LOSES(r)).toBe(false);
  });
  it('but an unsound one that throws the rook away is a Mistake', () => {
    const r = sac(ev({ cpWhite: 300, pv: ['g2g3', 'g8h7'] }), ev({ cpWhite: 0, pv: ['g7h6', 'g2g4'] }));
    expect(LOSES(r)).toBe(true);
    expect(r.cls).toMatch(/mistake|blunder/);
  });
});
