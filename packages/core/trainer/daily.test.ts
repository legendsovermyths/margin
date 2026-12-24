import { describe, expect, it } from 'vitest';
import { MIN_PUZZLES, SLOTS, activeMs, dayAttempts, dayKey, nextSlot, paceOf, recapOf, todayLines, weekMarks } from './daily';
import { pointsBelow, type Attempt, type DailySlot } from './puzzles';

const MIN = 60_000;
// A Wednesday morning, local time.
const NOW = new Date(2026, 11, 23, 9, 0).getTime();
const DAY = dayKey(NOW);

function attempt(slot: DailySlot, at: number, o: Partial<Attempt> & { day?: string; focus?: string } = {}): Attempt {
  const { day = dayKey(at), focus = 'pin', ...rest } = o;
  return { puzzleId: `p${at}`, at, puzzleRating: 1500, themes: slot === 'focus' ? [focus] : [], solved: true, assisted: false, timeMs: 30_000, rated: false, daily: { day, slot, focus }, ...rest };
}

/** Seeded random numbers (mulberry32). */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Play whole sessions with a solver of the given speed, choosing puzzles with nextSlot. */
function simulate(o: { speed: number; short?: boolean; history?: Attempt[]; games?: number; reviews?: number; off?: number; runs?: number }) {
  const rnd = random(1);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const minutes: number[] = [];
  const sizes: number[] = [];
  let clean = 0;
  let total = 0;
  for (let r = 0; r < (o.runs ?? 400); r++) {
    let t = NOW;
    const day: Attempt[] = [];
    let supply = { games: o.games ?? 5, reviews: o.reviews ?? 3 };
    const solve = (slot: DailySlot) => {
      const chance = 1 / (1 + 10 ** (-(pointsBelow(SLOTS[slot].success) - (o.off ?? 0)) / 400));
      const timeMs = Math.min(180, SLOTS[slot].seconds * o.speed * Math.exp(0.7 * normal())) * 1000;
      const solved = rnd() < chance;
      t += timeMs;
      day.push(attempt(slot, t, { solved, timeMs, day: DAY }));
      t += (solved ? 13 : 40) * 1000;
      total++;
      if (solved) clean++;
    };
    for (;;) {
      const slot = nextSlot({ day, elapsedMs: activeMs(day, t), pace: paceOf([...(o.history ?? []), ...day]), short: !!o.short, quiet: true, ...supply });
      if (slot === 'done') break;
      if (slot === 'game') supply = { ...supply, games: supply.games - 1 };
      if (slot === 'review') supply = { ...supply, reviews: supply.reviews - 1 };
      solve(slot);
    }
    if (!o.short) solve('stretch');
    minutes.push(activeMs(day, t) / MIN + 0.75);
    sizes.push(day.length);
  }
  const at = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.floor(q * xs.length)]!;
  return { median: at(minutes, 0.5), p90: at(minutes, 0.9), within: minutes.filter((m) => m >= 14.5 && m <= 20).length / minutes.length, puzzles: at(sizes, 0.5), clean: clean / total };
}

describe('session length', () => {
  it.each([0.6, 1, 1.6, 2])('a full session takes 15–20 minutes at %sx the typical time, from the first day', (speed) => {
    const s = simulate({ speed });
    expect(s.median).toBeGreaterThan(15);
    expect(s.median).toBeLessThan(18.5);
    expect(s.p90).toBeLessThan(21);
    expect(s.within).toBeGreaterThan(0.75);
  });
  it('a quick solver gets more puzzles than a slow one', () => {
    expect(simulate({ speed: 0.6 }).puzzles).toBeGreaterThan(simulate({ speed: 2 }).puzzles + 5);
  });
  it('about three in four are solved cleanly', () => {
    const { clean } = simulate({ speed: 1 });
    expect(clean).toBeGreaterThan(0.7);
    expect(clean).toBeLessThan(0.82);
  });
  it('holds with no games and no reviews, and when the difficulty is off', () => {
    for (const o of [{ games: 0, reviews: 0 }, { off: 150 }, { off: -150 }]) expect(simulate({ speed: 1, ...o }).median).toBeGreaterThan(14.5);
  });
  it('a short session takes about 8 minutes', () => {
    const s = simulate({ speed: 1, short: true });
    expect(s.median).toBeGreaterThan(6);
    expect(s.median).toBeLessThan(10);
  });
});

describe('nextSlot', () => {
  const base = { elapsedMs: 0, pace: 1, short: false, games: 3, reviews: 1, quiet: true };
  it('opens with an easy one, then your own game', () => {
    expect(nextSlot({ ...base, day: [] })).toBe('warmup');
    expect(nextSlot({ ...base, day: [attempt('warmup', NOW)] })).toBe('game');
  });
  it('puts a focus puzzle where there is no game or review to use', () => {
    expect(nextSlot({ ...base, games: 0, day: [attempt('warmup', NOW)] })).toBe('focus');
  });
  it('asks "your move" only when there are quiet positions to mix in', () => {
    const day = [attempt('warmup', NOW), attempt('game', NOW + 1), attempt('focus', NOW + 2)];
    expect(nextSlot({ ...base, day })).toBe('judge');
    expect(nextSlot({ ...base, day, quiet: false })).toBe('focus');
  });
  it('stops in the end even when no time goes by', () => {
    const day = Array.from({ length: 12 }, (_, i) => attempt('focus', NOW + i, { timeMs: 1 }));
    expect(nextSlot({ ...base, day })).not.toBe('done');
    expect(nextSlot({ ...base, short: true, day })).toBe('done');
  });
  it('is over after the harder puzzle, whatever time is left', () => {
    expect(nextSlot({ ...base, day: [attempt('warmup', NOW), attempt('stretch', NOW + 1)] })).toBe('done');
  });
});

describe('time and days', () => {
  it('leaves out breaks, so a session can be picked up later', () => {
    const day = [attempt('warmup', NOW), attempt('focus', NOW + 60_000), attempt('focus', NOW + 5 * 60 * MIN)];
    // Three 30-second solves and the 30 seconds between the first two; not the five hours.
    expect(activeMs(day)).toBe(120_000);
    expect(activeMs(day, NOW + 9 * 60 * MIN)).toBe(120_000);
  });
  it('pace starts typical and follows clean solves', () => {
    expect(paceOf([])).toBe(1);
    const slow = Array.from({ length: 30 }, (_, i) => attempt('focus', NOW + i, { timeMs: 90_000 }));
    expect(paceOf(slow)).toBeGreaterThan(1.7);
    expect(paceOf(slow.map((a) => ({ ...a, solved: false })))).toBe(1);
  });
  it('marks a day once enough puzzles are done, Monday first', () => {
    const monday = NOW - 2 * 24 * 60 * MIN;
    const xs = [...Array.from({ length: MIN_PUZZLES }, (_, i) => attempt('focus', monday + i)), attempt('focus', NOW - 24 * 60 * MIN)];
    const week = weekMarks(xs, NOW);
    expect(week.map((d) => d.done)).toEqual([true, false, false, false, false, false, false]);
    expect(week.findIndex((d) => d.today)).toBe(2);
  });
});

describe('words', () => {
  it('the card only mentions what there is', () => {
    expect(todayLines({ games: 7, reviews: 1, focus: 'pin', reviewed: true })).toEqual(['3 positions from your own games', 'This week’s focus: pins', '1 puzzle you missed before']);
    expect(todayLines({ games: 0, reviews: 0, focus: 'fork', reviewed: false })).toEqual(['This week’s focus: forks', 'Review games to add your own mistakes']);
  });
  it('the recap compares the focus with last time and gives the rating change', () => {
    const before = NOW - 24 * 60 * MIN;
    const xs = [
      attempt('focus', before, { solved: false, rated: true, ratingAfter: 1490 }),
      attempt('focus', before + 1000, { rated: true, ratingAfter: 1500 }),
      attempt('game', NOW, { solved: false }),
      attempt('focus', NOW + MIN, { rated: true, ratingAfter: 1512.4 }),
    ];
    expect(recapOf(xs, [], DAY).lines).toContain('Puzzle rating 1512, still finding your level.');
    const history = Array.from({ length: 20 }, (_, i) => attempt('focus', before - 1e9 + i, { rated: true, ratingAfter: 1480, daily: undefined }));
    const r = recapOf([...history, ...xs], [], DAY);
    expect(dayAttempts(xs, DAY)).toHaveLength(2);
    expect(r.headline).toBe('1 of 2 solved cleanly in 2 minutes');
    expect(r.lines).toEqual([
      'You solved 0 of 1 position from your own games.',
      'Pins: 1 of 1, after 1 of 2 last time.',
      'Puzzle rating 1512, up 12.',
      '1 miss will come back over the next days.',
    ]);
  });
});
