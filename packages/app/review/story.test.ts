import { describe, expect, it } from 'vitest';
import type { AccuracyOutput, GameSummary } from '@margin/core/pipeline/passes';
import type { ModelTelling } from '@margin/core/story/check';
import type { Game } from '@margin/core/types';
import type { RecapRow } from '../db/rows';
import { askForTelling, phasesOf, toldOf } from './story';

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Level until a blunder by Black, after which White, the reader, stays far ahead and resigns or wins. */
function reviewed(result: '1-0' | '0-1') {
  const wins = [...Array<number>(9).fill(50), ...Array<number>(11).fill(90)];
  return {
    game: { id: 'g', result, termination: 'won by resignation', white: { name: 'Ada' }, black: { name: 'Bo' }, myColor: 'w', initialFen: FEN, timeControl: { baseSec: 600, incSec: 0, raw: '600' } },
    plies: wins.map((_, i) => ({ san: 'Nf3', color: i % 2 ? 'b' : 'w', moveNumber: (i >> 1) + 1, fenAfter: FEN })),
    winsWhite: [50, ...wins],
    classify: { moves: wins.map((_, i) => ({ cls: i === 9 ? 'blunder' : 'good' })) },
    explain: { facts: wins.map(() => ({ phase: 'middlegame' })) },
  } as unknown as Parameters<typeof toldOf>[0];
}
const answer = (text: string): ModelTelling & { model: string } => ({ model: 'm', headline: 'You resigned a winning game.', sentences: [{ text, from: ['c2'] }] });
const GOOD = 'One mistake by your opponent in the middlegame put you in front.';

describe('the story of a review', () => {
  it('puts not giving up a good game before any other advice', () => {
    expect(toldOf(reviewed('0-1'), undefined, 'Look at every check.')!.tip).toMatch(/^Before you resign/);
    expect(toldOf(reviewed('1-0'), undefined, 'Look at every check.')!.tip).toBe('Look at every check.');
  });

  it('shows a model’s words only when they were written from the same facts and have a headline', () => {
    const told = toldOf(reviewed('0-1'))!;
    const row: RecapRow = { gameId: 'g', stamp: told.stamp, model: 'm', headline: 'H.', text: 'T.', createdAt: 1 };
    expect(toldOf(reviewed('0-1'), row)).toMatchObject({ headline: 'H.', text: 'T.', unasked: false });
    expect(toldOf(reviewed('0-1'), { ...row, stamp: 'old' })!.unasked).toBe(true);
    expect(toldOf(reviewed('0-1'), { ...row, headline: undefined })!.unasked).toBe(true);
  });

  it('asks again with the reason after a refusal, then keeps its own words', async () => {
    const told = toldOf(reviewed('0-1'))!;
    const retries: (string | undefined)[] = [];
    const say = (...texts: string[]) => (r: { retry?: string }) => (retries.push(r.retry), Promise.resolve(answer(texts[retries.length - 1]!)));
    expect(await askForTelling('a', told, say('You lost a queen in the middlegame.', GOOD))).toMatchObject({ model: 'm', text: GOOD });
    expect(retries[0]).toBeUndefined();
    expect(retries[1]).toContain('queen');
    retries.length = 0;
    expect(await askForTelling('b', told, say('Nxe5 won it.', 'Nxe5 won it.'))).toMatchObject({ model: 'margin', headline: 'You resigned a winning game.' });
    expect(await askForTelling('c', told, () => Promise.reject(new Error('offline')))).toBeUndefined();
  });
});

describe('accuracy beside your own average', () => {
  const by = (w: number, b: number) => ({ w, b });
  const accuracy = { byPhase: { opening: by(80, 10), middlegame: by(60, 10), endgame: { w: undefined, b: undefined } } } as unknown as AccuracyOutput;
  const past = (i: number, o: Partial<GameSummary> = {}) => ({ gameId: `p${i}`, playedAt: i, timeClass: 'rapid', myColor: 'b', accuracyByPhase: { opening: by(1, 70), middlegame: { w: 1, b: i < 3 ? 50 : undefined } }, ...o }) as unknown as GameSummary;
  const g = { id: 'g', myColor: 'w', timeClass: 'rapid', playedAt: 50 } as Game;

  it('uses your side of earlier games at the same speed, and only when there are enough', () => {
    const summaries = [1, 2, 3, 4, 5].map((i) => past(i));
    expect(phasesOf(g, accuracy, [...summaries, past(99), past(6, { timeClass: 'blitz' })])).toEqual([
      { phase: 'opening', value: 80, usual: 70 },
      { phase: 'middlegame', value: 60 },
    ]);
  });
});
