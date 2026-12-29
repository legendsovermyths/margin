import { describe, expect, it } from 'vitest';
import type { ExplainFacts } from '../explain/facts';
import type { MoveClass } from '../types';
import { checkTelling, type ModelTelling } from './check';
import { storyOf, type StoryInput } from './story';
import { chapterRows, storyFacts, storyRows, tellStory } from './tell';

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

interface Options {
  me?: 'w' | 'b' | null;
  result?: '1-0' | '0-1' | '1/2-1/2';
  end?: string;
  /** Grades and facts by ply; everything else is a good move. */
  cls?: Record<number, MoveClass>;
  facts?: Record<number, Partial<ExplainFacts>>;
  sans?: Record<number, string>;
  /** Each side's clock after a ply, in seconds. */
  clock?: (ply: number) => number;
  middlegame?: number;
  endgame?: number;
}

/** A game from White's winning chances after each move. White is the reader unless told otherwise. */
function game(wins: number[], o: Options = {}): StoryInput {
  const phase = (i: number) => (i >= (o.endgame ?? 60) ? 'endgame' : i >= (o.middlegame ?? 10) ? 'middlegame' : 'opening');
  return {
    game: { result: o.result ?? '0-1', termination: o.end ?? 'Bo won by resignation', white: { name: 'Ada' }, black: { name: 'Bo' }, myColor: o.me === null ? undefined : (o.me ?? 'w'), initialFen: FEN, timeControl: { baseSec: 600 } },
    plies: wins.map((_, i) => ({ san: o.sans?.[i] ?? 'Nf3', color: i % 2 ? 'b' : 'w', moveNumber: (i >> 1) + 1, fenAfter: FEN, ...(o.clock ? { clockMs: o.clock(i) * 1000 } : {}) })),
    winsWhite: [50, ...wins],
    moves: wins.map((_, i) => ({ cls: o.cls?.[i] ?? 'good' })),
    facts: wins.map((_, i) => ({ phase: phase(i), ...o.facts?.[i] })),
  } as unknown as StoryInput;
}

/** Chances that move evenly from `a` to `b`, falling on White's moves and rising on Black's. */
function drift(a: number, b: number, plies: number): number[] {
  const steps = Math.ceil(plies / 2);
  return Array.from({ length: plies }, (_, i) => {
    const done = b < a ? Math.floor(i / 2) + 1 : Math.floor((i + 1) / 2);
    return Math.round(a + ((b - a) * Math.min(done, steps)) / steps);
  });
}
const flat = (w: number, plies: number) => Array<number>(plies).fill(w);

/** Level, one blunder, a slow way back, then a slide in which no move is a mistake: the game a single-mistake summary can't see. */
const FOUGHT = game([...flat(50, 12), 10, 10, ...drift(10, 60, 16), ...flat(60, 2), ...drift(60, 6, 8), ...flat(4, 10)], { cls: { 12: 'blunder' }, endgame: 14 });

describe('a game as chapters', () => {
  it('sees the loser’s comeback, and a slide in which no single move is a mistake', () => {
    const s = storyOf(FOUGHT)!;
    expect(s.chapters.map((c) => c.kind)).toEqual(['quiet', 'fall', 'rise', 'fall']);
    expect(s.chapters[1]).toMatchObject({ ply: 12, mistakes: 1 });
    expect(s.chapters[3]).toMatchObject({ gradual: true });
    expect(s.chapters[3]!.ply).toBeUndefined();
    const t = tellStory(s);
    expect(t.headline).toBe('You fought back to level, then it got away.');
    expect(t.text).toContain('you fought back from a bad position to level');
    expect(t.text).toContain('none of them a big mistake by itself');
    expect(storyRows(s).find((r) => r.id === 'good')!.label).toBe('Your best stretch');
  });

  it('names no move anywhere in the summary', () => {
    const s = storyOf(FOUGHT)!;
    const all = [tellStory(s).headline, tellStory(s).text, ...chapterRows(s).flatMap((r) => [r.title, r.detail, r.chances]), ...storyRows(s).flatMap((r) => [r.label, r.text])].join(' ');
    expect(all).not.toMatch(/\b[a-h][1-8]\b|\bmove \d|\d+\./i);
  });

  it('says plainly when a winning game was given up', () => {
    const s = storyOf(game([...flat(50, 9), ...flat(90, 11)], { cls: { 9: 'blunder' } }))!;
    expect(tellStory(s).headline).toBe('You resigned a winning game.');
    expect(tellStory(storyOf(game([...flat(50, 9), ...flat(90, 11)], { cls: { 9: 'blunder' }, end: 'Bo won on time' }))!).headline).toBe('You ran out of time in a winning position.');
    expect(tellStory(storyOf(game([...flat(50, 9), ...flat(20, 11)], { result: '1-0', end: 'Ada won by resignation' }))!).headline).toBe('Your opponent resigned in a winning position.');
  });

  it('says mistake only of a move the review calls one', () => {
    const text = (cls?: MoveClass) => tellStory(storyOf(game([...flat(50, 12), ...flat(8, 12)], cls ? { cls: { 12: cls } } : {}))!).text;
    expect(text('blunder')).toContain('one mistake of yours');
    expect(text()).toContain('one move of yours');
    expect(text()).not.toContain('mistake');
    expect(text('inaccuracy')).not.toContain('mistake');
  });

  it('gives the reason when there is one, but a lost piece only when it was taken for nothing', () => {
    const loses: Partial<ExplainFacts> = { loses: { role: 'rook', square: 'e5', color: 'w' }, materialLost: 5 };
    const cause = (facts: Partial<ExplainFacts>, reply = 'Bxe5') => storyOf(game([...flat(50, 12), ...flat(8, 12)], { cls: { 12: 'blunder' }, facts: { 12: facts }, sans: { 13: reply } }))!.chapters[1]!.cause;
    expect(cause(loses)).toEqual({ kind: 'lost', piece: 'rook' });
    expect(cause(loses, 'Bb3')).toBeUndefined();
    expect(cause({ ...loses, took: 'queen' })).toBeUndefined();
    expect(cause({ ...loses, lostEitherWay: true })).toBeUndefined();
    expect(cause({ missedMateIn: 2 })).toEqual({ kind: 'missed-mate' });
    expect(cause({ allowsMateIn: 3, matedAnyway: true })).toBeUndefined();
  });

  it('tells mistakes that undo each other as one chapter', () => {
    const s = storyOf(game([...flat(50, 11), 90, 10, 90, 10, ...flat(10, 10)], { cls: { 11: 'blunder', 12: 'blunder', 13: 'blunder', 14: 'blunder' } }))!;
    expect(s.chapters.map((c) => c.kind)).toEqual(['quiet', 'wild']);
    expect(tellStory(s).text).toContain('both sides made big mistakes in turn');
  });

  it('brings in the clock when time ran short, or a big move was rushed', () => {
    const wins = [...flat(50, 12), ...flat(8, 12)];
    const short = storyOf(game(wins, { cls: { 12: 'blunder' }, clock: (i) => (i % 2 ? 400 : i >= 12 ? 40 : 90) }))!;
    expect(storyRows(short).find((r) => r.id === 'clock')!.text).toBe('You had 1:30 when that began and 0:40 when it ended. Your opponent had 6:40.');
    expect(storyOf(game(wins, { cls: { 12: 'blunder' }, clock: () => 400 }))!.clock).toBeUndefined();
    // Not in the costliest part, but as the game was lost.
    const late = storyOf(game([...flat(50, 12), ...flat(5, 2), ...flat(95, 1), ...flat(95, 5), ...flat(20, 12)], { cls: { 12: 'blunder', 20: 'blunder' }, clock: (i) => (i % 2 ? 300 : i >= 20 ? 60 : 200) }))!;
    expect(late.clock?.kind).toBe('short');
  });

  it('tells a game that is nobody’s from the winner’s side, and says nothing of an unfinished one', () => {
    const s = storyOf(game([...flat(50, 12), ...flat(8, 12)], { me: null, cls: { 12: 'blunder' } }))!;
    expect(tellStory(s).headline).toMatch(/^Black /);
    expect(storyRows(s)).toEqual([]);
    expect(storyOf({ ...FOUGHT, game: { ...FOUGHT.game, result: '*' } })).toBeUndefined();
  });
});

describe('the checker for a model’s telling', () => {
  const s = storyOf(FOUGHT)!;
  const good: ModelTelling = {
    headline: 'You fought back from the brink, then let it go.',
    sentences: [
      { text: 'One mistake of yours in the middlegame put your opponent in front.', from: ['c2'] },
      { text: 'You came back in the endgame and even got ahead.', from: ['c3'] },
      { text: 'Then the game slipped away over several moves, and you resigned.', from: ['c4', 'end'] },
    ],
  };
  const with1 = (text: string, from = ['c2']): ModelTelling => ({ ...good, sentences: [{ text, from }, ...good.sentences.slice(1)] });
  const ok = (m: ModelTelling, x = s) => expect(checkTelling(m, x)).toEqual({ ok: true });
  const no = (m: ModelTelling, x = s) => expect(checkTelling(m, x).ok, JSON.stringify(m)).toBe(false);

  it('accepts natural wording of the facts, and Margin’s own', () => {
    ok(good);
    const t = tellStory(s);
    const ids = storyFacts(s).map((f) => f.id);
    ok({ headline: t.headline, sentences: t.text.split(/(?<=\.) /).map((text) => ({ text, from: ids })) });
  });
  it('wants every sentence to rest on a fact, in order, and to stay within it', () => {
    no(with1('One mistake of yours in the middlegame put your opponent in front.', []));
    no(with1('One mistake of yours in the middlegame put your opponent in front.', ['c9']));
    no({ ...good, sentences: [...good.sentences].reverse() });
    no(with1('One mistake of yours in the endgame put your opponent in front.'));
    no(with1('You lost a rook in the middlegame.'));
    no(with1('Three mistakes of yours put your opponent in front.'));
  });
  it('refuses moves, numbers, invented reasons and the wrong player', () => {
    no(with1('Nxe5 in the middlegame put your opponent in front.'));
    no(with1('A mistake cost you 40 points in the middlegame.'));
    no(with1('You got careless in the middlegame.'));
    no(with1('Their attack broke through in the middlegame.'));
    no({ ...good, headline: 'You came back and won.' });
    no({ ...good, headline: 'Your opponent resigned a winning game.' });
    no(with1('A mistake by your opponent in the middlegame changed the game.'));
  });
  it('lets a lost win be called one, but not a game that was never won', () => {
    const lost = storyOf(game([...flat(50, 11), ...flat(92, 9), ...flat(8, 12)], { cls: { 11: 'blunder', 20: 'blunder' } }))!;
    const one = (headline: string): ModelTelling => ({ headline, sentences: [{ text: 'One mistake by your opponent in the middlegame put you in front.', from: ['c2'] }] });
    ok(one('You had this one won, and it slipped away.'), lost);
    no(one('You had this one won, and it slipped away.'), storyOf(game([...flat(50, 12), ...flat(8, 12)], { cls: { 12: 'blunder' } }))!);
  });
});
