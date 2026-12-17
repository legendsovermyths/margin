import { describe, expect, it } from 'vitest';
import { DEFAULT_RATING, ratePuzzle, update } from './glicko2';

describe('Glicko-2', () => {
  it("matches Glickman's worked example", () => {
    const r = update({ rating: 1500, rd: 200, vol: 0.06 }, [
      { rating: 1400, rd: 30, score: 1 },
      { rating: 1550, rd: 100, score: 0 },
      { rating: 1700, rd: 300, score: 0 },
    ]);
    expect(r.rating).toBeCloseTo(1464.06, 1);
    expect(r.rd).toBeCloseTo(151.52, 1);
    expect(r.vol).toBeCloseTo(0.05999, 4);
  });
  it('wins raise and losses lower the rating; uncertainty shrinks', () => {
    const up = ratePuzzle(DEFAULT_RATING, { rating: 1500, rd: 80 }, true);
    const down = ratePuzzle(DEFAULT_RATING, { rating: 1500, rd: 80 }, false);
    expect(up.rating).toBeGreaterThan(1500);
    expect(down.rating).toBeLessThan(1500);
    expect(up.rd).toBeLessThan(350);
  });
  it('solving a much easier puzzle gains little', () => {
    const settled = { rating: 1800, rd: 60, vol: 0.06 };
    const easy = ratePuzzle(settled, { rating: 1000, rd: 80 }, true).rating - 1800;
    const hard = ratePuzzle(settled, { rating: 2200, rd: 80 }, true).rating - 1800;
    expect(easy).toBeLessThan(1);
    expect(hard).toBeGreaterThan(easy * 5);
  });
  it('no games only widens the deviation', () => {
    const r = update({ rating: 1700, rd: 50, vol: 0.06 }, []);
    expect(r.rating).toBe(1700);
    expect(r.rd).toBeGreaterThan(50);
  });
});
