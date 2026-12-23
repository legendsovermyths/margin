import { describe, expect, it } from 'vitest';
import type { Classification } from '../classify/classify';
import type { ExplainFacts } from '../explain/facts';
import type { MoveClass } from '../types';
import { accuracyContext, guidedMoments, takeawayFrom, usualAccuracy, wentWell, whatDecided, type GuideInput } from './guide';

/** A game from White's winning chances after each move; `cls` grades the odd ones out. */
function game(o: { wins: number[]; result?: GuideInput['game']['result']; me?: 'w' | 'b'; cls?: Record<number, MoveClass>; extra?: Record<number, Partial<Classification>>; termination?: string }): GuideInput {
  const plies = o.wins.map((_, i) => ({ san: `N${'abcdefgh'[i % 8]}3`, color: i % 2 === 0 ? ('w' as const) : ('b' as const), moveNumber: Math.floor(i / 2) + 1 }));
  const winsWhite = [50, ...o.wins];
  const moves = plies.map((p, i) => {
    const drop = (p.color === 'w' ? 1 : -1) * (winsWhite[i]! - winsWhite[i + 1]!);
    const loss = o.extra?.[i]?.loss ?? Math.max(0, drop) / 100;
    return { cls: o.cls?.[i] ?? 'good', loss, gradeLoss: loss, bestWin: 95, afterWin: 95 - 100 * loss, ...o.extra?.[i] } as Classification;
  });
  const facts = plies.map((p, i) => ({ ply: i, moveNumber: p.moveNumber, side: p.color === 'w' ? 'White' : 'Black', moveSan: p.san, cls: moves[i]!.cls, evalBefore: '0.0', evalAfter: '0.0', lossPct: 0, bestLineSan: [], replyLineSan: [], motifsPlayed: [], motifsMissed: [], threats: [], phase: 'middlegame' }) as ExplainFacts);
  return { game: { result: o.result ?? '1-0', white: { name: 'Ada' }, black: { name: 'Bo' }, myColor: o.me, termination: o.termination }, plies, winsWhite, moves, facts } as GuideInput;
}

describe('what decided the game', () => {
  const swing = { wins: [52, 48, 20, 18, 15, 85, 88, 90], cls: { 5: 'blunder' as const } };
  it('names the last turn, from the reader’s side', () => {
    expect(whatDecided(game({ ...swing, me: 'w' }))).toBe('The game turned on 3… Nf3. Before it, you were losing; after it, you were winning.');
    expect(whatDecided(game({ ...swing, me: 'b' }))).toBe('The game turned on 3… Nf3. Before it, you were winning; after it, you were losing.');
    expect(whatDecided(game(swing))).toBe('The game turned on 3… Nf3. Before it, Ada was losing; after it, Ada was winning.');
  });
  it('knows when the clock decided it, not the board', () => {
    expect(whatDecided(game({ wins: [50, 30, 12, 8], result: '1-0', me: 'b', termination: 'Ada won on time' }))).toBe('You ran out of time in a position you were winning.');
  });
  it('explains a draw that was a win', () => {
    expect(whatDecided(game({ wins: [60, 88, 90, 90, 50, 50], result: '1/2-1/2', me: 'w' }))).toBe('You were winning until 3. Ne3, which let the game slip to a draw.');
    expect(whatDecided(game({ wins: [52, 48], result: '1/2-1/2' }))).toBe('Neither side was ever clearly winning.');
  });
  it("doesn't claim a resignation nobody recorded, and grades the position as the review does", () => {
    expect(whatDecided(game({ wins: [52, 48], result: '1-0', me: 'b' }))).toBe('The game ended with the position still about even.');
    expect(whatDecided(game({ wins: [52, 48], result: '1-0', me: 'b', termination: 'Ada won by resignation' }))).toBe('You resigned, though the position was still about even.');
    expect(whatDecided(game({ wins: [50, 33], result: '1-0', me: 'b', termination: 'Ada won on time' }))).toBe('You ran out of time in a position that was better for you.');
  });
  it('sees a win given away by agreeing to a draw', () => {
    expect(whatDecided(game({ wins: [52, 95], result: '1/2-1/2', me: 'w' }))).toBe('You were winning when the game ended in a draw.');
  });
  it('says nothing about an unfinished game', () => {
    expect(whatDecided(game({ wins: [50, 50], result: '*' }))).toBeUndefined();
  });
});

describe('the guided moments', () => {
  const peers = (share: number) => ({ peers: { share, played: 0.1 } });
  it('takes the three that can teach the most, in game order, and only the reader’s', () => {
    const g = game({
      wins: new Array<number>(20).fill(50), me: 'w',
      cls: { 0: 'mistake', 4: 'blunder', 5: 'blunder', 8: 'mistake', 12: 'blunder', 16: 'mistake' },
      extra: { 0: { loss: 0.12, ...peers(0.3) }, 4: { loss: 0.4, ...peers(0.6) }, 5: { loss: 0.9, ...peers(0.9) }, 8: { loss: 0.11, ...peers(0.3) }, 12: { loss: 0.35, ...peers(0.7) }, 16: { loss: 0.2, ...peers(0.8) } },
    });
    expect(guidedMoments(g)).toEqual({ plies: [4, 12, 16], finer: false });
  });
  it('turns to finer points only after a game without mistakes', () => {
    const g = game({ wins: new Array<number>(8).fill(50), me: 'w', extra: { 2: { group: 'finer', loss: 0.09 }, 5: { group: 'finer', loss: 0.2 } } });
    expect(guidedMoments(g)).toEqual({ plies: [2], finer: true });
    expect(guidedMoments(game({ wins: [50, 50], me: 'w' }))).toEqual({ plies: [], finer: false });
  });
});

describe('what went well, and accuracy in context', () => {
  it('prefers a rare find, then a run of good moves', () => {
    const find = game({ wins: new Array<number>(6).fill(50), me: 'w', extra: { 4: { group: 'credit', peers: { share: 0.2, played: 0.1 } } } });
    expect(wentWell(find, 'w')?.ply).toBe(4);
    const run = game({ wins: new Array<number>(14).fill(50), me: 'w', cls: { 0: 'mistake' } });
    expect(wentWell(run, 'w')).toEqual({ ply: 2, text: 'You played 6 good moves in a row from move 2.' });
  });
  it('compares with players of the same rating, and only where that was measured', () => {
    expect(usualAccuracy(1000, 'rapid')).toEqual([54, 81]);
    expect(usualAccuracy(1100, 'rapid')).toEqual([57, 82]);
    expect(usualAccuracy(300, 'rapid')).toBeUndefined();
    expect(accuracyContext(90, 1000, 'rapid', true)).toBe('higher than usual at your level (54–81%)');
    expect(accuracyContext(70, undefined, 'rapid', true)).toBeUndefined();
  });
});

describe('the takeaway', () => {
  const g = game({ wins: new Array<number>(6).fill(50), me: 'w', cls: { 2: 'blunder' } });
  g.facts[2]!.missedMateIn = 1;
  g.facts[2]!.bestSan = 'Qh7#';
  const past = (playedAt: number, tip?: 'checks-first', color: 'w' | 'b' = 'w') => ({ playedAt, myColor: 'w' as const, slips: [{ ply: 1, color, lost: 20, phase: 'opening' as const, ...(tip ? { tip } : {}) }] });

  it('ties it to earlier games only, and only to your own mistakes', () => {
    const recent = [past(1, 'checks-first'), past(2, 'checks-first'), past(3), past(4, 'checks-first', 'b'), past(99, 'checks-first')];
    expect(takeawayFrom(g, recent, 50)).toEqual({ tip: 'Look at every check you can give before anything else.', plies: [2], history: 'It would have helped in 3 of your last 5 reviewed games.' });
  });
  it('says nothing about history that could be chance', () => {
    expect(takeawayFrom(g, [past(1, 'checks-first'), past(2)], 50)?.history).toBeUndefined();
    expect(takeawayFrom(game({ wins: [50, 50], me: 'w' }), [], 50)).toBeUndefined();
  });
});
