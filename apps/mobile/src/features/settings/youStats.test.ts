import { describe, expect, it } from 'vitest';
import type { GameSummary } from '@margin/core/pipeline/passes';
import { youStats } from './youStats';

const game = (i: number, acc: number, errors: Partial<Record<'opening' | 'middlegame' | 'endgame', number>> = {}, myColor: 'w' | 'b' | null = 'b'): GameSummary =>
  ({
    gameId: `g${i}`,
    playedAt: 1000 + i,
    myColor: myColor ?? undefined,
    accuracy: { w: 50, b: acc },
    errorsByPhase: {
      opening: { w: 0, b: errors.opening ?? 0 },
      middlegame: { w: 9, b: errors.middlegame ?? 0 },
      endgame: { w: 0, b: errors.endgame ?? 0 },
    },
  }) as unknown as GameSummary;

describe('your stats', () => {
  it('averages your last games against the ones before, oldest first, from your side only', () => {
    const older = Array.from({ length: 10 }, (_, i) => game(i, 50));
    const newer = Array.from({ length: 10 }, (_, i) => game(10 + i, 70));
    const st = youStats([...newer, ...older, game(99, 99, {}, null)]);
    expect(st.reviewed).toBe(20);
    expect(st.recent).toBe(70);
    expect(st.before).toBe(50);
    expect(st.trend[0]!.accuracy).toBe(50);
    expect(st.trend.at(-1)!.accuracy).toBe(70);
  });

  it('has no comparison until there are more games than the window', () => {
    const st = youStats([game(1, 60), game(2, 80)]);
    expect(st.recent).toBe(70);
    expect(st.before).toBeUndefined();
  });

  it('names the phase where most of your errors come, only when it is a clear pattern', () => {
    const many = Array.from({ length: 8 }, (_, i) => game(i, 60, { middlegame: 1 }));
    expect(youStats([...many, game(9, 60, { opening: 1, endgame: 1 })]).errorPhase).toEqual({ phase: 'middlegame', count: 8, total: 10 });
    // The opponent's errors (White here) never count; too few of yours says nothing.
    expect(youStats([game(1, 60, { middlegame: 2 }), game(2, 60, { opening: 1 })]).errorPhase).toBeUndefined();
    // Spread evenly: no pattern.
    expect(youStats(Array.from({ length: 9 }, (_, i) => game(i, 60, { [(['opening', 'middlegame', 'endgame'] as const)[i % 3]!]: 1 }))).errorPhase).toBeUndefined();
  });
});
