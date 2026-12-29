import { describe, expect, it } from 'vitest';
import type { EngineEval, EngineLine, MoveClass } from '../types';
import { classifyMove } from '../classify/classify';
import { tagMove } from '../tactics/motifs';
import { buildFacts, type ExplainFacts } from './facts';
import { composeBubble, explainText, type Perspective } from './bubble';
import { NUMBER_RE, SAN_RE, validateBubble, validateExplanation, vocabulary } from './validate';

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
  { ...base, cls: 'inaccuracy', evalAfter: '−0.2', bestSan: 'd4', bestEval: '+0.4', bestLineSan: ['d4', 'd5', 'c4'], plan: ['d4', 'c4'], planQuiet: true },
  { ...base, cls: 'blunder', evalAfter: '#−2', bestSan: 'g3', bestEval: '+0.4', bestLineSan: ['g3'], replyLineSan: ['Qh4+', 'g3', 'Qxg3#'], allowsMateIn: 2, avoidsMate: true },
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

/**
 * What the retired second generator (explain/templates.ts) said for each
 * variant. The merged explanation must keep every move, number and tactical
 * claim it made, so dropping the second text loses no facts.
 */
const RETIRED: string[] = [
  'Best. Nf3 is the engine’s top choice (+0.4).',
  'Forced. Nf3 was the only legal move.',
  "Book. Nf3 is opening theory (Queen's Gambit Declined: Two Knights Variation).",
  'Book. Nf3 is opening theory.',
  // Naming a move that is hardly better taught nothing.
  'Excellent.',
  'Good. Nf3 is playable, but d4 was more precise (+0.5).',
  'Great. Nf3 is the only move that holds 0.0; the next best move loses about 23 percentage points of winning chances.',
  'Brilliant. Bxh7+ sacrifices the bishop on h7, and the engine rates it the best move (+0.4).',
  'Blunder. Nf3 allows Nc2+, which forks the king and the rook. Best was Kd1 (+0.4).',
  'Mistake. Nf3 lets the opponent win the knight on f3 with Bxf3. Best was d4 (+0.4).',
  'Inaccuracy. Nf3 changes the evaluation from +0.4 to −0.2. Best was d4 (+0.4).',
  'Blunder. Nf3 allows a forced mate in 2, starting with Qh4+. Best was g3 (+0.4).',
  'Inaccuracy. Nf3 misses a forced mate in 3. Best was Qh7+, with mate in 3.',
  'Miss. After Bb4, Nxe5 would have taken advantage (+1.6); Nf3 lets the chance pass (+0.3).',
  'Mistake. Nf3 changes the evaluation from +5.2 to 0.0. Best was Kd2 (+5.2). The tablebase confirms this turns a win into a draw.',
  'Miss. Nf3 misses mate in 1 with Qg7#. The evaluation after it is +9.4.',
  'Miss. Nf3 misses mate in 1 with Qg7#. It still mates, but in 4.',
  'Excellent. Nf3 mates in 5, but Qh7+ mates faster, in 4.',
  'Blunder. Nf3 takes the bishop, but Qxc1 wins the queen for it. Best was Qh4 (+0.1).',
];
const CLAIMS = /\b(forks?|pins?|skewers?|sacrific\w*|mate|tablebase|win|draw|either way|only)\b/gi;

describe('the explanation', () => {
  it.each(variants.map((v, i) => [i, v.cls, v] as const))('variant %i (%s) passes the checkers from every side', (_i, _cls, f) => {
    const text = explainText(f);
    expect(validateExplanation(text, f)).toEqual({ ok: true });
    for (const perspective of ['you', 'opponent', 'neutral'] as Perspective[]) {
      const b = composeBubble(f, { perspective });
      expect(validateBubble(b.sentence, f, perspective), b.sentence).toEqual({ ok: true });
    }
  });

  it.each(variants.map((v, i) => [i, v] as const))('variant %i keeps every fact the retired template stated', (i, f) => {
    const b = composeBubble(f, { perspective: 'neutral' });
    const shown = `${b.headline} ${b.evalText} ${b.sentence}`;
    const old = RETIRED[i]!;
    const sans = [...old.matchAll(SAN_RE)].map((m) => m[0]);
    for (const san of sans) expect(shown, `${san} from: ${old}`).toContain(san);
    // Evaluations other than the one after the move are left to the graph and the engine lines, by design.
    const dropped = new Set([f.bestEval, f.evalBefore].filter((x) => x !== f.evalAfter));
    const numbers = [...old.replace(SAN_RE, ' ').matchAll(NUMBER_RE)].map((m) => m[0]).filter((n) => !dropped.has(n));
    for (const n of numbers) expect(shown, `${n} from: ${old}`).toContain(n);
    for (const m of old.matchAll(CLAIMS)) {
      const stem = m[0].toLowerCase().replace(/(s|es|ed|ing)$/, '').slice(0, 6);
      expect(shown.toLowerCase(), `${m[0]} from: ${old}`).toContain(stem);
    }
  });

  it('says the verdict once, then what happens and what was better', () => {
    expect(explainText(variants[8]!)).toBe('Nf3 is a blunder. This allows Nc2+, which forks the king and the rook. Better was Kd1.');
    expect(explainText(variants[9]!)).toBe('Nf3 is a mistake. This lets Bxf3 win the knight on f3. Better was d4.');
    expect(explainText(variants[10]!)).toBe("Nf3 is an inaccuracy. No piece is lost right away: this one is about where the pieces go. The engine's plan was d4, then c4.");
    expect(explainText(variants[11]!)).toBe('Nf3 is a blunder. This allows mate in 2, starting with Qh4+. Better was g3, which avoids it.');
    expect(explainText(variants[12]!)).toBe('Nf3 is an inaccuracy. This misses mate in 3 with Qh7+.');
    expect(explainText(variants[13]!)).toBe('Nf3 is a miss. After Bb4, Nxe5 would have taken advantage.');
    expect(explainText(variants[14]!)).toBe('Nf3 is a mistake. The engine prefers Kd2. The tablebase confirms this turns a win into a draw.');
    expect(explainText(variants[18]!)).toBe('Nf3 is a blunder. White takes the bishop, but Qxc1 wins the queen for it. Better was Qh4.');
    expect(composeBubble(variants[18]!, { perspective: 'you' }).sentence).toBe('You take the bishop, but Qxc1 wins the queen for it. Better was Qh4.');
    // Never the evaluation change on its own.
    for (const f of variants) expect(explainText(f)).not.toMatch(/evaluation goes from/);
  });

  it('never repeats the class word after the headline', () => {
    for (const f of variants) {
      const { sentence } = composeBubble(f, { perspective: 'you' });
      expect(sentence.toLowerCase(), sentence).not.toMatch(new RegExp(`\\b(${['inaccuracy', 'mistake', 'blunder', 'miss', 'brilliant', 'excellent'].join('|')})\\b`));
    }
  });

  it('names the better move’s tactic, and on a great move says why it is great first', () => {
    const missedFork = { ...variants[10]!, motifsMissed: [fork], bestLineSan: ['d4', 'Nc2+', 'Kd1', 'Nxa1'], plan: undefined };
    expect(composeBubble(missedFork, { perspective: 'you' }).sentence).toBe('This misses d4, which forks the king and the rook.');
    const missedForkMiss = { ...variants[13]!, motifsMissed: [fork], bestLineSan: ['Nxe5', 'Nc2+', 'Kd1', 'Nxa1'] };
    expect(composeBubble(missedForkMiss, { perspective: 'you' }).sentence).toBe('After Bb4, Nxe5 forks the king and the rook.');
    const greatFork = { ...variants[6]!, motifsPlayed: [fork], ideas: [{ kind: 'develops' as const, piece: { role: 'knight' as const, square: 'f3' }, polarity: 'good' as const }] };
    const g = composeBubble(greatFork, { perspective: 'you' }).sentence;
    expect(g).toBe('The only move that holds; anything else gives up about 23 percentage points of winning chances. You fork the king and the rook.');
    expect(validateBubble(g, greatFork, 'you')).toEqual({ ok: true });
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
    const text = explainText(facts);
    expect(text).toBe('Nb4 is a blunder. This misses Nc7+, which forks the king and the rook.');
    expect(facts.missedWin).toMatchObject({ net: 5, wins: { role: 'rook', square: 'a8' }, attacks: { piece: { role: 'rook', square: 'a8' }, undefended: true } });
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
    const t = explainText(bc4);
    expect(t).toBe('Bc4 is excellent. After this, exf3 wins the knight on f3, but material was going to be lost either way. Bxe4 was only slightly better.');
    expect(validateExplanation(t, bc4)).toEqual({ ok: true });
  });
  it('rejects "either way" wording without the fact', () => {
    const t = 'Bc4 drops the knight on f3, but it was lost either way.';
    expect(validateExplanation(t, bc4).ok).toBe(true);
    expect(validateExplanation(t, { ...bc4, lostEitherWay: undefined })).toEqual({ ok: false, reason: 'unsupported either-way claim' });
    expect(validateExplanation('Bc4 leaves the knight on f3, which could not be saved.', { ...bc4, lostEitherWay: undefined }).ok).toBe(false);
  });
});
