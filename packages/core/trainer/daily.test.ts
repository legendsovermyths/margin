import { describe, expect, it } from 'vitest';
import { MIN_PUZZLES, SLOTS, activeMs, dayAttempts, dayKey, paceOf, planLines, planSlots, planStamp, recapOf, weekMarks, type DayPlan, type PlanItem } from './daily';
import { themeOffsets } from './level';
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

/** A solver of the given speed over a week of sessions: the day's list is fixed before it starts, from the pace seen so far. */
function simulate(o: { speed: number; short?: boolean; games?: number; reviews?: number; off?: number; days?: number }) {
  const rnd = random(1);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const minutes: number[] = [];
  const sizes: number[] = [];
  let clean = 0;
  let total = 0;
  for (let r = 0; r < 150; r++) {
    const history: Attempt[] = [];
    for (let d = 0; d < (o.days ?? 7); d++) {
      let t = NOW + d * 24 * 60 * MIN;
      const day: Attempt[] = [];
      const { slots, shortSize } = planSlots({ pace: paceOf(history), games: o.games ?? 5, reviews: o.reviews ?? 3, quiet: true });
      for (const slot of o.short ? slots.slice(0, shortSize) : [...slots, 'stretch' as const]) {
        const chance = 1 / (1 + 10 ** (-(pointsBelow(SLOTS[slot].success) - (o.off ?? 0)) / 400));
        const timeMs = Math.min(180, SLOTS[slot].seconds * o.speed * Math.exp(0.7 * normal())) * 1000;
        const solved = rnd() < chance;
        t += timeMs;
        day.push(attempt(slot, t, { solved, timeMs }));
        t += (solved ? 13 : 40) * 1000;
        total++;
        if (solved) clean++;
      }
      history.push(...day);
      // The first day only learns your pace.
      if (d === 0 && o.days !== 1) continue;
      minutes.push(activeMs(day, t) / MIN + 0.75);
      sizes.push(day.length);
    }
  }
  const at = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.floor(q * xs.length)]!;
  return { median: at(minutes, 0.5), p90: at(minutes, 0.9), within: minutes.filter((m) => m >= 14 && m <= 23).length / minutes.length, puzzles: at(sizes, 0.5), clean: clean / total };
}

describe('session length', () => {
  it.each([0.6, 1, 1.6, 2])('a full session takes 15–20 minutes at %sx the typical time, once your pace is known', (speed) => {
    const s = simulate({ speed });
    expect(s.median).toBeGreaterThan(14.5);
    expect(s.median).toBeLessThan(20);
    expect(s.within).toBeGreaterThan(0.7);
  });
  it('is close on the first day at a typical pace', () => {
    const s = simulate({ speed: 1, days: 1 });
    expect(s.median).toBeGreaterThan(14.5);
    expect(s.p90).toBeLessThan(23);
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
    for (const o of [{ games: 0, reviews: 0 }, { off: 150 }, { off: -150 }]) expect(simulate({ speed: 1, ...o }).median).toBeGreaterThan(14);
  });
  it('the short part takes about 8 minutes', () => {
    const s = simulate({ speed: 1, short: true });
    expect(s.median).toBeGreaterThan(6);
    expect(s.median).toBeLessThan(10);
  });
});

describe('the list', () => {
  const base = { pace: 1, games: 3, reviews: 1, quiet: true };
  it('opens with an easy one and your own game, and mixes the kinds', () => {
    const { slots, shortSize } = planSlots(base);
    expect(slots.slice(0, 4)).toEqual(['warmup', 'game', 'focus', 'review']);
    expect(shortSize).toBeGreaterThanOrEqual(MIN_PUZZLES);
    expect(slots.filter((s) => s === 'review')).toHaveLength(1);
    expect(slots.some((s, i) => s === 'focus' && slots[i + 1] === 'focus')).toBe(false);
  });
  it('gives way to the focus and other weak spots where there are no games, reviews or quiet positions', () => {
    const { slots } = planSlots({ ...base, games: 0, reviews: 0, quiet: false });
    expect(new Set(slots)).toEqual(new Set(['warmup', 'focus', 'mix', ...(slots.includes('defend') ? ['defend'] : [])]));
  });
  it('a list you started beats a later one made elsewhere the same day, and yesterday’s never wins', () => {
    const h = 60 * MIN;
    const started = planStamp({ builtAt: NOW, started: true }, NOW + h);
    const later = planStamp({ builtAt: NOW + 5 * h }, NOW + 5 * h);
    expect(started).toBeGreaterThan(later);
    expect(later).toBeGreaterThan(planStamp({ builtAt: NOW }, NOW));
    const lastNight = planStamp({ builtAt: NOW - 12 * h, started: true }, NOW - 6 * h);
    expect(planStamp({ builtAt: NOW }, NOW)).toBeGreaterThan(lastNight);
  });
  it('sets a theme by how you do on it, and trusts few results little', () => {
    const tries = (theme: string, n: number, solved: boolean) => Array.from({ length: n }, (_, i) => ({ ...attempt('focus', NOW + i, { themes: [theme], solved, daily: undefined }), source: 'bank' }));
    const offset = themeOffsets([...tries('fork', 30, true), ...tries('pin', 30, false), ...tries('skewer', 1, false)]);
    expect(offset('fork')).toBe(150);
    expect(offset('pin')).toBe(-200);
    expect(offset('skewer')).toBeGreaterThan(-60);
    expect(offset('never')).toBe(0);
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
  it('a session after midnight still belongs to the evening', () => {
    const late = new Date(2026, 11, 28, 1, 30).getTime(); // A Monday, by the calendar.
    expect(dayKey(late)).toBe('2026-12-27');
    expect(weekMarks([], late).findIndex((d) => d.today)).toBe(6);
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
  it('the card says what is in it and why, and only what there is', () => {
    const puzzle = { id: 'x', fen: '', moves: [], rating: 1500, rd: 80, popularity: 90, plays: 100, themes: [] };
    const it = (slot: DailySlot, playedAt?: number): PlanItem => ({ slot, source: 'bank', rated: true, puzzle: { ...puzzle, ...(playedAt ? { source: { gameId: 'g', ply: 1, played: 'Qh5', opponent: 'ada', playedAt } } : {}) } });
    const plan: DayPlan = { day: DAY, builtAt: NOW, level: 1818, basis: { rating: 1204, timeClass: 'rapid' }, focus: 'pin', seen: { missed: 4, allowed: 1, games: 20 }, items: [], shortSize: 4, minutes: [15, 8] };
    expect(planLines(plan, [it('game', NOW - 5 * 24 * 60 * MIN), it('game', NOW - 24 * 60 * MIN), it('review')], true, NOW)).toEqual([
      '2 positions from your own games, the latest against ada yesterday',
      'This week’s focus: pins, missed 4 times in your last 20 games',
      '1 puzzle you missed before',
      'Set to your level, from your rapid rating of 1204 and your puzzles',
    ]);
    expect(planLines({ ...plan, basis: 'puzzles', seen: { missed: 0, allowed: 2, games: 3 } }, [], true, NOW)).toEqual(['This week’s focus: pins, allowed twice in your last 3 games', 'Set to your level, from your puzzle results']);
    expect(planLines({ ...plan, basis: undefined, seen: undefined }, [it('focus')], false, NOW)).toEqual(['This week’s focus: pins', 'Review games to add your own mistakes']);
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
