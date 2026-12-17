import { describe, expect, it } from 'vitest';
import type { EngineEval, EngineLine } from '@shared/types';
import { winPctFromCp } from '../maths/winprob';
import { THRESHOLDS, classifyMove, thresholdScaleFor, type ClassifyInput } from './classify';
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
  it('scales thresholds when asked', () => {
    const after = cpForWin(50 - 6);
    const r = classifyMove(input({ after: ev({ cpWhite: after, pv: ['e7e5'] }), thresholdScale: 1.3 }));
    expect(r.cls).toBe('good');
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

describe('rating-aware thresholds', () => {
  it('is strict for strong players and gentler for beginners', () => {
    expect(thresholdScaleFor(undefined)).toBe(1);
    expect(thresholdScaleFor(2400)).toBe(1);
    expect(thresholdScaleFor(2000)).toBe(1);
    expect(thresholdScaleFor(1300)).toBeCloseTo(1.25);
    expect(thresholdScaleFor(400)).toBe(1.5);
  });
  it('never changes mate handling', () => {
    const r = classifyMove(
      input({ before: ev({ mateWhite: 1, pv: ['e2e4'] }), after: ev({ cpWhite: 600, pv: ['e7e5'] }), thresholdScale: 1.5 }),
    );
    expect(r.cls).toBe('miss');
  });
});
