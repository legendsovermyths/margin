import { describe, expect, it } from 'vitest';
import type { MoveClass } from '@shared/types';
import type { CoachPersona } from '../coach/prompt';
import type { Idea } from '../ideas/ideas';
import { composeBubble, type Perspective } from './bubble';
import type { ExplainFacts } from './facts';
import { validateBubble } from './validate';

const base = (over: Partial<ExplainFacts> = {}): ExplainFacts => ({
  ply: 5,
  moveNumber: 3,
  side: 'Black',
  moveSan: 'Bd6',
  cls: 'good',
  evalBefore: '+0.3',
  evalAfter: '+0.38',
  lossPct: 3,
  bestSan: 'Nf6',
  bestEval: '+0.3',
  bestLineSan: ['Nf6'],
  replyLineSan: ['d4'],
  motifsPlayed: [],
  motifsMissed: [],
  threats: [],
  phase: 'opening',
  ...over,
});

const IDEAS: Record<Idea['kind'], Idea> = {
  develops: { kind: 'develops', piece: { role: 'bishop', square: 'd6' }, polarity: 'good' },
  castles: { kind: 'castles', wing: 'king', polarity: 'good' },
  'centre-pawn': { kind: 'centre-pawn', piece: { role: 'pawn', square: 'e5' }, polarity: 'good' },
  'blocks-centre-pawn': { kind: 'blocks-centre-pawn', piece: { role: 'bishop', square: 'd6' }, target: { role: 'pawn', square: 'd7' }, polarity: 'bad' },
  'early-queen': { kind: 'early-queen', piece: { role: 'queen', square: 'h4' }, polarity: 'bad' },
  'moves-twice': { kind: 'moves-twice', piece: { role: 'knight', square: 'g4' }, polarity: 'bad' },
  'king-walk': { kind: 'king-walk', piece: { role: 'king', square: 'e7' }, polarity: 'bad' },
  attacks: { kind: 'attacks', piece: { role: 'pawn', square: 'a6' }, target: { role: 'bishop', square: 'b5' }, polarity: 'good' },
  defends: { kind: 'defends', piece: { role: 'pawn', square: 'd6' }, target: { role: 'knight', square: 'e5' }, polarity: 'good' },
  retreats: { kind: 'retreats', piece: { role: 'bishop', square: 'a4' }, polarity: 'good' },
  trades: { kind: 'trades', piece: { role: 'bishop', square: 'f3' }, target: { role: 'knight', square: 'f3' }, polarity: 'neutral' },
  'passed-pawn': { kind: 'passed-pawn', piece: { role: 'pawn', square: 'd5' }, fresh: true, polarity: 'good' },
  'king-active': { kind: 'king-active', piece: { role: 'king', square: 'e3' }, polarity: 'good' },
};
const PHASE: Partial<Record<Idea['kind'], ExplainFacts['phase']>> = { 'passed-pawn': 'endgame', 'king-active': 'endgame', trades: 'middlegame', attacks: 'middlegame' };
const PERSONAS: CoachPersona[] = ['warm', 'wit', 'strict', 'commentator'];
const SIDES: Perspective[] = ['you', 'opponent', 'neutral'];

describe('coach bubble', () => {
  it('reads like the screenshots', () => {
    const d6 = composeBubble(base({ ideas: [IDEAS.develops, IDEAS['blocks-centre-pawn']] }), { perspective: 'you', persona: 'warm' });
    expect(d6.headline).toBe('Bd6 is good');
    expect(d6.evalText).toBe('+0.38');
    expect(d6.sentence).toMatch(/^You .*bishop.*, but it .*d-pawn\.$/);
    const opp = composeBubble(base({ side: 'White', moveSan: 'Bg5', ideas: [{ kind: 'develops', piece: { role: 'bishop', square: 'g5' }, polarity: 'good' }] }), { perspective: 'opponent' });
    expect(opp.sentence).toMatch(/^Your opponent .*their bishop/);
    const oo = composeBubble(base({ moveSan: 'O-O', cls: 'excellent', ideas: [IDEAS.castles] }), { perspective: 'you', persona: 'strict' });
    expect(oo).toMatchObject({ headline: 'O-O is excellent', sentence: 'You castle kingside.' });
  });

  it('puts mates and material before ideas', () => {
    const f = base({ cls: 'blunder', ideas: [IDEAS.develops], replyLineSan: ['Qxc1'], took: 'bishop', loses: { role: 'queen', square: 'c1', color: 'b' }, materialLost: 6, bestSan: 'Qh4', bestEval: '−7.4' });
    expect(composeBubble(f, { perspective: 'you' }).sentence).toBe('You take the bishop, but Qxc1 wins the queen for it. Better was Qh4 (−7.4).');
    const mate = base({ cls: 'miss', fasterMateIn: 1, playedMateIn: 4, bestSan: 'Ra7#', ideas: [IDEAS.attacks] });
    expect(composeBubble(mate, { perspective: 'opponent' }).sentence).toBe('Ra7# was mate in 1; this still mates, but in 4.');
    const blunderWithIdea = composeBubble(base({ cls: 'mistake', ideas: [IDEAS.develops], bestSan: 'Nf6', bestEval: '+0.3' }), { perspective: 'you' });
    expect(blunderWithIdea.sentence).toMatch(/, but Nf6 was stronger \(\+0\.3\)\.$/);
  });

  it('falls back by class when there is nothing else to say', () => {
    expect(composeBubble(base({ cls: 'best', bestSan: undefined }), { perspective: 'you', persona: 'strict' }).sentence).toBe("The engine's first choice.");
    expect(composeBubble(base({ cls: 'forced' }), { perspective: 'you' }).sentence).toBe('It was the only legal move.');
    const book = base({ cls: 'book', openingName: 'Italian Game', ideas: [IDEAS.develops] });
    const last = composeBubble(book, { perspective: 'you', lastBook: true }).sentence;
    expect(last).toBe('This is the Italian Game. The game leaves theory after this move.');
    expect(validateBubble(last, book, 'you')).toEqual({ ok: true });
  });

  for (const [kind, idea] of Object.entries(IDEAS) as [Idea['kind'], Idea][]) {
    it(`every voice and side passes the checker for ${kind}, and needs the idea`, () => {
      for (const cls of ['good', 'excellent', 'mistake'] as MoveClass[]) {
        for (let ply = 0; ply < 3; ply++) {
          const f = base({ cls, ply, phase: PHASE[kind] ?? 'opening', ideas: [idea] });
          for (const persona of PERSONAS) {
            for (const perspective of SIDES) {
              const b = composeBubble(f, { perspective, persona });
              expect(b.sentence, `${kind} ${persona} ${perspective}`).not.toMatch(/\{|\}/);
              expect(validateBubble(b.sentence, f, perspective), `${kind}/${cls}/${persona}/${perspective}: ${b.sentence}`).toEqual({ ok: true });
              expect(validateBubble(b.sentence, { ...f, ideas: [] }, perspective).ok, `passes without the idea: ${b.sentence}`).toBe(false);
            }
          }
        }
      }
    });
  }

  it('rejects ideas that were not detected, wrong sides and wrong phases', () => {
    const f = base({ ideas: [IDEAS.develops] });
    expect(validateBubble('You castle kingside.', f, 'you').ok).toBe(false);
    expect(validateBubble('You develop your bishop.', f, 'opponent').ok).toBe(false);
    expect(validateBubble('Your opponent develops their bishop.', f, 'you').ok).toBe(false);
    expect(validateBubble('In the endgame you develop your bishop.', f, 'you').ok).toBe(false);
    expect(validateBubble('You develop your bishop and win the queen.', f, 'you').ok).toBe(false);
    expect(validateBubble('You develop your bishop.', f, 'you')).toEqual({ ok: true });
  });
});

describe('bubble tone', () => {
  it('rejects praise on an error, in any wording', () => {
    const f = base({ cls: 'mistake', ideas: [IDEAS.retreats] });
    for (const t of ['You wisely move the bishop out of danger.', 'You sensibly move the bishop out of danger.', 'A clever retreat with the bishop.']) {
      expect(validateBubble(t, f, 'you').ok, t).toBe(false);
    }
    expect(validateBubble('You move the bishop out of danger.', f, 'you')).toEqual({ ok: true });
  });
});
