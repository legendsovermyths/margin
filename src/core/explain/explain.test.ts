import { describe, expect, it } from 'vitest';
import type { EngineEval, EngineLine, MoveClass } from '@shared/types';
import { classifyMove } from '../classify/classify';
import { tagMove } from '../tactics/motifs';
import { buildFacts, type ExplainFacts } from './facts';
import { templateExplanation } from './templates';
import { validateExplanation, vocabulary } from './validate';

function ev(...lines: (Partial<EngineLine> & { pv?: string[] })[]): EngineEval {
  return {
    engine: 'stockfish',
    version: 't',
    limits: {},
    multipv: lines.length,
    depth: 20,
    lines: lines.map((l, i) => ({ rank: i + 1, cpWhite: l.cpWhite, mateWhite: l.mateWhite, pvUci: l.pv ?? [] })),
  };
}

const base: ExplainFacts = {
  ply: 20,
  moveNumber: 11,
  side: 'White',
  moveSan: 'Nf3',
  cls: 'best',
  evalBefore: '+0.4',
  evalAfter: '+0.4',
  lossPct: 0,
  bestLineSan: ['Nf3', 'Nc6', 'Bb5'],
  replyLineSan: ['Nc6', 'Bb5'],
  motifsPlayed: [],
  motifsMissed: [],
  threats: [],
  phase: 'opening',
};

const fork = {
  kind: 'fork' as const,
  by: { role: 'knight' as const, square: 'c7', color: 'b' as const },
  targets: [
    { role: 'king' as const, square: 'e1', color: 'w' as const },
    { role: 'rook' as const, square: 'a8', color: 'w' as const },
  ],
  lineSan: ['Nc2+', 'Kd1', 'Nxa1'],
  gain: 5,
};

const variants: ExplainFacts[] = [
  { ...base, cls: 'best' },
  { ...base, cls: 'forced' },
  { ...base, cls: 'book', openingName: "Queen's Gambit Declined: Two Knights Variation" },
  { ...base, cls: 'book' },
  { ...base, cls: 'excellent', bestSan: 'd4', bestEval: '+0.5', bestLineSan: ['d4', 'd5'] },
  { ...base, cls: 'good', bestSan: 'd4', bestEval: '+0.5', bestLineSan: ['d4', 'd5'] },
  { ...base, cls: 'great', onlyMoveGap: 23, evalAfter: '0.0' },
  { ...base, cls: 'brilliant', sacrifice: { role: 'bishop', square: 'h7', color: 'w' }, moveSan: 'Bxh7+', bestLineSan: ['Bxh7+', 'Kxh7', 'Ng5+'] },
  {
    ...base,
    cls: 'blunder',
    evalAfter: '−3.1',
    lossPct: 41,
    bestSan: 'Kd1',
    bestEval: '+0.4',
    bestLineSan: ['Kd1', 'Nc6'],
    replyLineSan: ['Nc2+', 'Kd1', 'Nxa1'],
    threats: [fork],
    materialLost: 5,
  },
  { ...base, cls: 'mistake', evalAfter: '−1.2', bestSan: 'd4', bestEval: '+0.4', bestLineSan: ['d4'], replyLineSan: ['Bxf3', 'gxf3'], loses: { role: 'knight', square: 'f3', color: 'w' }, materialLost: 3 },
  { ...base, cls: 'inaccuracy', evalAfter: '−0.2', bestSan: 'd4', bestEval: '+0.4', bestLineSan: ['d4'] },
  { ...base, cls: 'blunder', evalAfter: '#−2', bestSan: 'g3', bestEval: '+0.4', bestLineSan: ['g3'], replyLineSan: ['Qh4+', 'g3', 'Qxg3#'], allowsMateIn: 2 },
  { ...base, cls: 'inaccuracy', evalAfter: '+6.1', evalBefore: '#3', bestSan: 'Qh7+', bestEval: '#3', bestLineSan: ['Qh7+', 'Kf8'], missedMateIn: 3 },
  { ...base, cls: 'miss', evalAfter: '+0.3', bestSan: 'Nxe5', bestEval: '+1.6', bestLineSan: ['Nxe5'], miss: { opponentSan: 'Bb4', opportunityPct: 18 } },
  {
    ...base,
    cls: 'mistake',
    evalAfter: '0.0',
    evalBefore: '+5.2',
    bestSan: 'Kd2',
    bestEval: '+5.2',
    bestLineSan: ['Kd2'],
    tablebase: { before: 'win', after: 'draw' },
    phase: 'endgame',
  },
  { ...base, cls: 'miss', evalBefore: '#1', evalAfter: '+9.4', bestSan: 'Qg7#', bestEval: '#1', bestLineSan: ['Qg7#'], missedMateIn: 1 },
  { ...base, cls: 'miss', evalBefore: '#1', evalAfter: '#3', bestSan: 'Qg7#', bestEval: '#1', bestLineSan: ['Qg7#'], fasterMateIn: 1, playedMateIn: 4, matesIn: 3 },
  { ...base, cls: 'excellent', evalBefore: '#4', evalAfter: '#4', bestSan: 'Qh7+', bestEval: '#4', bestLineSan: ['Qh7+'], fasterMateIn: 4, playedMateIn: 5, matesIn: 4 },
  { ...base, cls: 'blunder', evalAfter: '−7.5', bestSan: 'Qh4', bestEval: '+0.1', bestLineSan: ['Qh4'], replyLineSan: ['Qxc1'], took: 'bishop', loses: { role: 'queen', square: 'c1', color: 'b' }, materialLost: 6 },
];

describe('templates', () => {
  it.each(variants.map((v) => [v.cls, v] as const))('%s template passes the validator', (_cls, f) => {
    const text = templateExplanation(f);
    expect(text.length).toBeGreaterThan(10);
    expect(validateExplanation(text, f)).toEqual({ ok: true });
  });
  it('uses the facts verbatim', () => {
    expect(templateExplanation(variants[8]!)).toBe('Blunder. Nf3 allows Nc2+, which forks the king and the rook. Best was Kd1 (+0.4).');
    expect(templateExplanation(variants[9]!)).toBe('Mistake. Nf3 lets the opponent win the knight on f3 with Bxf3. Best was d4 (+0.4).');
    expect(templateExplanation(variants[11]!)).toBe('Blunder. Nf3 allows a forced mate in 2, starting with Qh4+. Best was g3 (+0.4).');
    expect(templateExplanation(variants[13]!)).toBe(
      'Miss. After Bb4, Nxe5 would have taken advantage (+1.6); Nf3 lets the chance pass (+0.3).',
    );
    expect(templateExplanation(variants[14]!)).toContain('turns a win into a draw');
    expect(templateExplanation(variants[15]!)).toBe('Miss. Nf3 misses mate in 1 with Qg7#. The evaluation after it is +9.4.');
    expect(templateExplanation(variants[16]!)).toBe('Miss. Nf3 misses mate in 1 with Qg7#. It still mates, but in 4.');
    expect(templateExplanation(variants[17]!)).toBe('Excellent. Nf3 mates in 5, but Qh7+ mates faster, in 4.');
    expect(templateExplanation(variants[18]!)).toBe('Blunder. Nf3 takes the bishop, but Qxc1 wins the queen for it. Best was Qh4 (+0.1).');
  });
});

describe('validator rejects unsupported claims', () => {
  const blunder = variants[8]!;
  const cases: [string, string][] = [
    ['an invented move', 'Blunder. Nf3 allows Qd5, winning the rook.'],
    ['an invented square', 'Blunder. Nf3 leaves the knight on g5 loose.'],
    ['an invented piece', 'Blunder. Nf3 allows Nc2+, which forks the king and the queen.'],
    ['an invented evaluation', 'Blunder. Nf3 drops to −5.4.'],
    ['an evaluation with its sign dropped', 'Blunder. Nf3 leaves White 3.1 down after Nc2+.'],
    ['a different class word', 'Mistake. Nf3 allows Nc2+.'],
    ['an unlicensed motif', 'Blunder. Nf3 walks into a pin after Nc2+.'],
    ['mate without a mate fact', 'Blunder. Nf3 allows Nc2+ and checkmate follows.'],
    ['praise of an error', 'Blunder. Nf3 is a strong developing idea, but Nc2+ forks the king and the rook.'],
    ['positional talk not in facts', 'Blunder. Nf3 weakens the center and allows Nc2+.'],
    ['missing the move', 'Blunder. This allows Nc2+, a fork.'],
    ['markdown', 'Blunder. **Nf3** allows Nc2+.'],
    ['too many sentences', 'Blunder. Nf3 is bad. It allows Nc2+. The rook falls. Kd1 was best. Really.'],
  ];
  it.each(cases)('%s', (_name, text) => {
    expect(validateExplanation(text, blunder).ok).toBe(false);
  });

  it('accepts a faithful rephrasing', () => {
    const ok = 'Blunder: after Nf3, the knight jumps to Nc2+ forking the king and the rook, winning 5 points. Kd1 was best (+0.4).';
    expect(validateExplanation(ok, blunder)).toEqual({ ok: true });
  });
  it('criticism of a best move is rejected', () => {
    expect(validateExplanation('Best. Nf3 is a weak move.', variants[0]!).ok).toBe(false);
  });
  it('allows opening names containing piece words', () => {
    const f = variants[2]!;
    expect(validateExplanation(`Book. Nf3 is theory in the ${f.openingName}.`, f).ok).toBe(true);
  });
  it('vocabulary derives squares from SAN', () => {
    const v = vocabulary(blunder);
    expect(v.squares.has('c2')).toBe(true);
    expect(v.sans.has('Nc2')).toBe(true);
    expect(v.pieces.has('queen')).toBe(false);
  });
});

describe('buildFacts on a real position', () => {
  it('describes a blunder that allows a fork, entirely from engine + board facts', () => {
    // Black has just allowed Nc7+? No: White to move plays a blunder Kf1?? that allows ...Nc2? Use a direct position.
    const fenBefore = 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1';
    // White plays Nb4?? (instead of Nc7+ which forks king and rook).
    const before = ev({ cpWhite: 900, pv: ['d5c7', 'e8d7', 'c7a8'] }, { cpWhite: -400, pv: ['d5f4'] });
    const fenAfter = 'r3k3/8/8/8/1N6/8/8/4K3 b - - 1 1';
    const after = ev({ cpWhite: -450, pv: ['a8a4', 'b4c2'] });
    const classification = classifyMove({
      color: 'w',
      uci: 'd5b4',
      fenBefore,
      legalMoveCount: 13,
      inBook: false,
      isPromotion: false,
      before,
      after,
    });
    expect(classification.cls).toBe('blunder' satisfies MoveClass);
    const motifsMissed = tagMove(fenBefore, 'd5c7', ['e8d7', 'c7a8']);
    const facts = buildFacts({
      ply: 0,
      moveNumber: 1,
      color: 'w',
      san: 'Nb4',
      uci: 'd5b4',
      fenBefore,
      fenAfter,
      before,
      after,
      classification,
      motifsPlayed: [],
      motifsMissed,
      threats: [],
      phase: 'endgame',
    });
    expect(facts.bestSan).toBe('Nc7+');
    const text = templateExplanation(facts);
    expect(text).toBe('Blunder. Nb4 changes the evaluation from +9.0 to −4.5. Best was Nc7+ (+9.0), which forks the king and the rook.');
    expect(validateExplanation(text, facts)).toEqual({ ok: true });
  });
});

describe('material lost either way', () => {
  const bc4: ExplainFacts = {
    ...base,
    moveSan: 'Bc4',
    cls: 'excellent',
    evalBefore: '−6.8',
    evalAfter: '−7.9',
    bestSan: 'Bxe4',
    bestEval: '−6.8',
    bestLineSan: ['Bxe4', 'Nxe4'],
    replyLineSan: ['exf3', 'Qxf3'],
    materialLost: 2,
    loses: { role: 'knight', square: 'f3', color: 'w' },
    lostEitherWay: true,
    phase: 'middlegame',
  };
  it('says so instead of calling the move nearly best', () => {
    const t = templateExplanation(bc4);
    expect(t).toBe('Excellent. After Bc4, exf3 wins the knight on f3, but material was going to be lost either way. Bxe4 (−6.8) was only slightly better.');
    expect(validateExplanation(t, bc4)).toEqual({ ok: true });
  });
  it('rejects "either way" wording without the fact', () => {
    const t = 'Bc4 drops the knight on f3, but it was lost either way.';
    expect(validateExplanation(t, bc4).ok).toBe(true);
    expect(validateExplanation(t, { ...bc4, lostEitherWay: undefined })).toEqual({ ok: false, reason: 'unsupported either-way claim' });
    expect(validateExplanation('Bc4 leaves the knight on f3, which could not be saved.', { ...bc4, lostEitherWay: undefined }).ok).toBe(false);
  });
});
