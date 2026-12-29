import { describe, expect, it } from 'vitest';
import type { MoveClass } from '../types';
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
  'takes-back': { kind: 'takes-back', piece: { role: 'knight', square: 'd4' }, target: { role: 'knight', square: 'd4' }, polarity: 'good' },
  takes: { kind: 'takes', piece: { role: 'knight', square: 'e4' }, target: { role: 'pawn', square: 'e4' }, polarity: 'good' },
  'escapes-check': { kind: 'escapes-check', piece: { role: 'king', square: 'g1' }, polarity: 'good' },
  checks: { kind: 'checks', piece: { role: 'queen', square: 'e7' }, polarity: 'good' },
  pins: { kind: 'pins', piece: { role: 'bishop', square: 'b5' }, target: { role: 'knight', square: 'c6' }, polarity: 'good' },
  'guards-pawn': { kind: 'guards-pawn', piece: { role: 'pawn', square: 'd3' }, target: { role: 'pawn', square: 'e4' }, polarity: 'good' },
  'seventh-rank': { kind: 'seventh-rank', piece: { role: 'rook', square: 'c7' }, polarity: 'good' },
  'open-file': { kind: 'open-file', piece: { role: 'rook', square: 'd1' }, half: false, polarity: 'good' },
  outpost: { kind: 'outpost', piece: { role: 'knight', square: 'd5' }, polarity: 'good' },
  blockades: { kind: 'blockades', piece: { role: 'king', square: 'd6' }, target: { role: 'pawn', square: 'd5' }, polarity: 'good' },
  'offers-trade': { kind: 'offers-trade', piece: { role: 'queen', square: 'e2' }, target: { role: 'queen', square: 'e7' }, polarity: 'good' },
  'opens-line': { kind: 'opens-line', piece: { role: 'pawn', square: 'e3' }, target: { role: 'bishop', square: 'f1' }, polarity: 'good' },
  'clears-castling': { kind: 'clears-castling', piece: { role: 'bishop', square: 'e2' }, wing: 'king', polarity: 'good' },
  'backs-up': { kind: 'backs-up', piece: { role: 'pawn', square: 'c3' }, target: { role: 'pawn', square: 'd4' }, polarity: 'good' },
  'gains-space': { kind: 'gains-space', piece: { role: 'pawn', square: 'a5' }, polarity: 'good' },
  luft: { kind: 'luft', piece: { role: 'pawn', square: 'h3' }, polarity: 'good' },
  'more-squares': { kind: 'more-squares', piece: { role: 'rook', square: 'd1' }, polarity: 'good' },
  'all-protected': { kind: 'all-protected', piece: { role: 'king', square: 'g1' }, polarity: 'neutral' },
};
const PHASE: Partial<Record<Idea['kind'], ExplainFacts['phase']>> = { 'passed-pawn': 'endgame', 'king-active': 'endgame', trades: 'middlegame', attacks: 'middlegame' };
const SIDES: Perspective[] = ['you', 'opponent', 'neutral'];

describe('coach bubble', () => {
  it('reads like the screenshots', () => {
    const d6 = composeBubble(base({ ideas: [IDEAS.develops, IDEAS['blocks-centre-pawn']] }), { perspective: 'you' });
    expect(d6.headline).toBe('Bd6 is good');
    expect(d6.evalText).toBe('+0.38');
    expect(d6.sentence).toMatch(/^You .*bishop.*, but it .*d-pawn\.$/);
    const opp = composeBubble(base({ side: 'White', moveSan: 'Bg5', ideas: [{ kind: 'develops', piece: { role: 'bishop', square: 'g5' }, polarity: 'good' }] }), { perspective: 'opponent' });
    expect(opp.sentence).toMatch(/^Your opponent .*their bishop/);
    const oo = composeBubble(base({ moveSan: 'O-O', cls: 'excellent', ideas: [IDEAS.castles] }), { perspective: 'you' });
    expect(oo).toMatchObject({ headline: 'O-O is excellent', sentence: 'Castling kingside tucks your king away and connects the rooks.' });
  });

  it('says when it was a close call, whatever else the move does', () => {
    const say = (over: Partial<ExplainFacts>) => {
      const f = base({ closeCall: true, ...over });
      const { sentence } = composeBubble(f, { perspective: 'you' });
      expect(validateBubble(sentence, f, 'you'), sentence).toEqual({ ok: true });
      // The same words are rejected when nothing was in doubt.
      expect(validateBubble(sentence, { ...f, closeCall: undefined }, 'you').ok).toBe(false);
      return sentence;
    };
    expect(say({})).toBe("It's a close call: Nf6 may be a little better.");
    expect(say({ ideas: [IDEAS.develops] })).toMatch(/^You .*bishop.*\. It's a close call: Nf6 may be a little better\.$/);
  });

  it('doesn’t blame a move for a mate that was coming anyway', () => {
    const f = base({ allowsMateIn: 4, matedAnyway: true, replyLineSan: ['Qh5+'] });
    const { sentence } = composeBubble(f, { perspective: 'you' });
    expect(sentence).toBe('Mate in 4 follows, starting with Qh5+, but mate was coming whatever was played.');
    expect(validateBubble(sentence, f, 'you')).toEqual({ ok: true });
    expect(validateBubble(sentence, { ...f, matedAnyway: undefined }, 'you').ok).toBe(false);
  });

  it('doesn’t call a move good when it cost a lot, or lets a mate come sooner', () => {
    const headline = (over: Partial<ExplainFacts>) => composeBubble(base(over), { perspective: 'you' }).headline;
    expect(headline({ group: 'finer', was: 'mistake' })).toBe('Bd6 is not the best move');
    expect(headline({ group: 'finer', was: 'inaccuracy' })).toBe('Bd6 is good');
    expect(headline({ hastensMate: { from: 6, to: 3 } })).toBe('Bd6 is not the best move');
    expect(headline({ allowsMateIn: 4, matedAnyway: true })).toBe('Bd6 is good');
  });

  it('adds a quiet second line, without naming the better move twice', () => {
    const note = (over: Partial<ExplainFacts>) => composeBubble(base({ peers: { share: 0.28, played: 0.1 }, ...over }), { perspective: 'you' }).note;
    expect(note({ group: 'credit', cls: 'best', bestSan: undefined })).toBe('A good find.');
    expect(note({ group: 'finer', was: 'inaccuracy', ideas: [IDEAS.develops] })).toBe('Finer point: Nf6 was stronger.');
    // "Playable, though Nf6 was more precise" has already named it.
    expect(note({ group: 'finer' })).toBeUndefined();
    expect(note({ group: 'work', cls: 'mistake' })).toBeUndefined();
    expect(note({})).toBeUndefined();
  });

  it('says where a quiet mistake leads as a likelihood', () => {
    const quiet = base({ cls: 'mistake', bestSan: 'exd5', outlook: { kind: 'room', gives: true } });
    expect(composeBubble(quiet, { perspective: 'you' }).sentence).toMatch(/^If both sides play well from here, most likely your pieces end up with less room\. Better was exd5/);
    const missed = composeBubble({ ...quiet, moveSan: 'Kg7', outlook: { kind: 'room', gives: false } }, { perspective: 'you' }).sentence;
    expect(missed).toMatch(/^After exd5, if both sides play well, most likely your pieces .*\. After Kg7, probably not\.$/);
    expect(validateBubble(missed, { ...quiet, moveSan: 'Kg7', outlook: { kind: 'room', gives: false } }, 'you')).toEqual({ ok: true });
  });

  it('puts mates and material before ideas', () => {
    const f = base({ cls: 'blunder', ideas: [IDEAS.develops], replyLineSan: ['Qxc1'], took: 'bishop', loses: { role: 'queen', square: 'c1', color: 'b' }, materialLost: 6, bestSan: 'Qh4', bestEval: '−7.4' });
    expect(composeBubble(f, { perspective: 'you' }).sentence).toBe('You take the bishop, but Qxc1 wins the queen for it. Better was Qh4.');
    const trade = base({ cls: 'blunder', moveSan: 'Bxh6', replyLineSan: ['gxh6'], took: 'pawn', loses: { role: 'bishop', square: 'h6', color: 'w' }, materialLost: 2, bestSan: 'O-O' });
    expect(composeBubble(trade, { perspective: 'you' }).sentence).toBe('You take the pawn, but gxh6 takes back, and a bishop is worth more than a pawn. Better was O-O.');
    expect(validateBubble(composeBubble(trade, { perspective: 'you' }).sentence, trade, 'you')).toEqual({ ok: true });
    expect(validateBubble('You take the pawn, but gxh6 takes back, and a bishop is worth more than a pawn.', { ...trade, took: 'knight' }, 'you').ok).toBe(false);
    const mate = base({ cls: 'miss', fasterMateIn: 1, playedMateIn: 4, bestSan: 'Ra7#', ideas: [IDEAS.attacks] });
    expect(composeBubble(mate, { perspective: 'opponent' }).sentence).toBe('Ra7# was mate in 1; this still mates, but in 4.');
    // An error is never praised for its idea, and never explained by the evaluation alone.
    const mistakeWithIdea = composeBubble(base({ cls: 'mistake', ideas: [IDEAS.develops], bestSan: 'Nf6', bestEval: '+0.3', bestLineSan: ['Nf6', 'd4', 'O-O'], plan: ['Nf6', 'O-O'], planQuiet: true }), { perspective: 'you' });
    expect(mistakeWithIdea.sentence).toBe("No piece is lost right away: this one is about where the pieces go. The engine's plan was Nf6, then O-O.");
  });

  it('falls back by class when there is nothing else to say', () => {
    expect(composeBubble(base({ cls: 'best', bestSan: undefined }), { perspective: 'you' }).sentence).toBe('This keeps the game level.');
    expect(composeBubble(base({ cls: 'best', bestSan: undefined, standing: 'better' }), { perspective: 'opponent' }).sentence).toBe('Your opponent keeps the advantage.');
    expect(composeBubble(base({ cls: 'forced' }), { perspective: 'you' }).sentence).toBe('It was the only legal move.');
    const book = base({ cls: 'book', openingName: 'Italian Game', ideas: [IDEAS.develops] });
    const last = composeBubble(book, { perspective: 'you', lastBook: true }).sentence;
    expect(last).toBe('This is the Italian Game. The game leaves theory after this move.');
    expect(validateBubble(last, book, 'you')).toEqual({ ok: true });
  });

  const EMPTY: Idea['kind'][] = ['escapes-check', 'checks', 'more-squares', 'all-protected'];
  it('says nothing rather than something empty', () => {
    const f = base({ cls: 'excellent', ideas: EMPTY.map((k) => IDEAS[k]) });
    expect(composeBubble(f, { perspective: 'you' }).sentence).toBe('This keeps the game level.');
  });

  for (const [kind, idea] of Object.entries(IDEAS) as [Idea['kind'], Idea][]) {
    if (EMPTY.includes(kind)) continue;
    it(`every side passes the checker for ${kind}, and needs the idea`, () => {
      // Errors only mention an idea when it is the drawback.
      for (const cls of (idea.polarity === 'bad' ? ['good', 'excellent', 'mistake'] : ['good', 'excellent']) as MoveClass[]) {
        for (let ply = 0; ply < 3; ply++) {
          const f = base({ cls, ply, phase: PHASE[kind] ?? 'opening', ideas: [idea] });
          for (const perspective of SIDES) {
            const b = composeBubble(f, { perspective });
            expect(b.sentence, `${kind} ${perspective}`).not.toMatch(/\{|\}/);
            expect(validateBubble(b.sentence, f, perspective), `${kind}/${cls}/${perspective}: ${b.sentence}`).toEqual({ ok: true });
            expect(validateBubble(b.sentence, { ...f, ideas: [] }, perspective).ok, `passes without the idea: ${b.sentence}`).toBe(false);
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

describe('why an error was an error', () => {
  const err = (over: Partial<ExplainFacts>) => base({ cls: 'mistake', moveSan: 'a5', bestSan: 'c6', bestLineSan: ['c6', 'Rae1', 'Qc7'], replyLineSan: ['Qxd5+', 'Kg7'], ...over });
  const pawnD5 = { role: 'pawn' as const, square: 'd5', color: 'b' as const };
  const cases: [string, Partial<ExplainFacts>, string][] = [
    [
      'an ignored threat',
      { ignoredThreat: { piece: pawnD5, bySan: 'Qf3', direct: true, replySan: 'Qxd5+' }, betterDoes: { kind: 'protects', piece: pawnD5 } },
      "Qf3 attacked the pawn on d5, and a5 doesn't deal with it: Qxd5+ wins it with check. Better was c6, which protects it.",
    ],
    ['a piece put en prise', { loose: { piece: pawnD5, cause: 'moved', replySan: 'Qxd5+' } }, 'This puts the pawn on d5, where Qxd5+ wins it. Better was c6.'],
    ['a defender taken away', { loose: { piece: pawnD5, cause: 'defender', replySan: 'Qxd5+' } }, 'This takes a defender away from the pawn on d5, and Qxd5+ wins it with check. Better was c6.'],
    [
      'a line opened to the king',
      { opensLine: { line: 'diagonal', moved: { role: 'pawn', square: 'd7', color: 'b' }, replySan: 'Qxd5+', pinned: { role: 'queen', square: 'e6', color: 'b' }, check: false } },
      'Moving the d-pawn opens the diagonal to your king, and Qxd5+ pins the queen to it. Better was c6.',
    ],
    ['a mate threat', { threat: { replySan: 'Qxd5+', lineSan: ['Rh5', 'Kxh5'], mateIn: 2 } }, 'After Qxd5+, the threat is mate, starting with Rh5. Better was c6.'],
    ['a material threat', { threat: { replySan: 'Qxd5+', lineSan: ['Nxf3+', 'gxf3'], gain: 6, wins: { role: 'queen', square: 'f3', color: 'b' }, winsFor: 'knight' } }, 'After Qxd5+, the threat is Nxf3+, which wins the queen on f3 for the knight. Better was c6.'],
    ['a line that wins a pawn', { lineLoss: { net: 1, lineSan: ['Qxd5+', 'Kg7'] }, betterDoes: { kind: 'covers', square: 'd5' } }, 'After this, Qxd5+ Kg7 wins a pawn. Better was c6, which covers d5.'],
    ['a weakened king', { kingCover: { pawnFile: 'h', landingSan: 'Qxd5+', check: true } }, "Pushing the h-pawn loosens your king's cover, and Qxd5+ gives check. Better was c6."],
    [
      'a missed win of a piece',
      { missedWin: { net: 5, wins: { role: 'rook', square: 'f2', color: 'w' }, winsLater: true, attacks: { piece: { role: 'rook', square: 'f2', color: 'w' }, undefended: true } } },
      'This misses c6, which attacks the rook on f2, and nothing defends it.',
    ],
    ['an inaccuracy with nothing concrete', { cls: 'inaccuracy', plan: ['c6', 'Qc7'], planQuiet: true }, "No piece is lost right away: this one is about where the pieces go. The engine's plan was c6, then Qc7."],
    ['a blunder with nothing concrete', { cls: 'blunder', plan: ['c6', 'Qc7'] }, "Both moves come out the same in material: this one is about where the pieces go. The engine's plan was c6, then Qc7."],
  ];
  for (const [name, over, text] of cases) {
    it(`explains ${name}, and every side passes the checker`, () => {
      const f = err(over);
      expect(composeBubble(f, { perspective: 'you' }).sentence).toBe(text);
      for (const perspective of SIDES) {
        const b = composeBubble(f, { perspective });
        expect(validateBubble(b.sentence, f, perspective), `${perspective}: ${b.sentence}`).toEqual({ ok: true });
      }
    });
  }

  it('rejects each kind of reason when its fact is missing', () => {
    const f = err({});
    for (const t of [
      "Qf3 attacked the pawn on d5, and a5 doesn't deal with it.",
      'After Qxd5+, the threat is mate.',
      "Pushing the h-pawn loosens your king's cover.",
      'This misses c6, which attacks the pawn on d5, and nothing defends it.',
      'This one is positional: nothing is won or lost in the next few moves.',
      'The damage is longer-term.',
      'Moving the d-pawn opens the diagonal to your king.',
      'After this, the pawn on d5 is no longer safe.',
    ]) {
      expect(validateBubble(t, f, 'you').ok, t).toBe(false);
    }
  });

  it('rejects an error explained only by the evaluation', () => {
    const f = err({ lineLoss: { net: 1, lineSan: ['Qxd5+', 'Kg7'] } });
    expect(validateBubble('The evaluation goes from −1.6 to +0.9. Better was c6.', { ...f, evalBefore: '−1.6', evalAfter: '+0.9' }, 'you')).toEqual({ ok: false, reason: 'no reason given' });
    expect(validateBubble('After this, Qxd5+ Kg7 wins a pawn.', f, 'you')).toEqual({ ok: true });
  });

  it('never praises an error for its idea', () => {
    const f = err({ cls: 'mistake', ideas: [IDEAS.develops], plan: ['c6', 'Qc7'] });
    expect(composeBubble(f, { perspective: 'you' }).sentence).not.toMatch(/develop/);
  });
});
