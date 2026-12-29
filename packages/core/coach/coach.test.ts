import { describe, expect, it } from 'vitest';
import type { TipId } from '../explain/tips';
import type { OwnGame } from '../journey/ratings';
import type { GameSummary } from '../pipeline/passes/summary';
import { focusChoices, progressOf } from './focus';
import { weekOf } from './week';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 30, 12).getTime(); // a Wednesday
const summary = (i: number, o: { won?: boolean; high?: number; tip?: TipId; lost?: number; ago?: number } = {}): GameSummary =>
  ({ gameId: `g${i}`, playedAt: NOW - (o.ago ?? i) * DAY, timeClass: 'rapid', myColor: 'w', result: o.won ? '1-0' : '0-1', accuracy: { w: 70, b: 70 }, slips: o.tip ? [{ ply: 1, color: 'w', lost: o.lost ?? 30, phase: 'opening', tip: o.tip }] : [], play: { high: o.high ?? 60, low: 40, final: 50, w: {}, b: {} } }) as unknown as GameSummary;
const many = (n: number, f: (i: number) => Parameters<typeof summary>[1]) => Array.from({ length: n }, (_, i) => summary(i, f(i)));

describe('what to work on', () => {
  it('is what cost the most points, won games let go included', () => {
    const c = focusChoices(many(20, (i) => ({ high: 90, won: i >= 8, ...(i % 2 ? { tip: 'what-attacks' as const, lost: 30 } : {}) })));
    expect(c.map((x) => x.id)).toEqual(['finish', 'what-attacks']);
    expect(c[0]!.why).toBe('You were winning in 20 of your last 20 games, and 8 of those weren’t won. That is about 8 wins let go.');
  });
  it('needs enough games, and more than a bad day', () => {
    expect(focusChoices(many(5, () => ({ tip: 'what-attacks' })))).toEqual([]);
    expect(focusChoices(many(20, (i) => (i < 2 ? { tip: 'what-attacks' } : {})))).toEqual([]);
  });
  it('is measured from when it began, and only judged after enough games', () => {
    const kept = { id: 'what-attacks' as const, since: NOW - 12.5 * DAY, base: { bad: 15, of: 20 } };
    expect(progressOf(kept, many(3, () => ({}))).text).toMatch(/0 of 3 games\. Before, in 15 of 20\. Too early to tell\.$/);
    expect(progressOf(kept, many(30, (i) => (i > 12 ? { tip: 'what-attacks' } : {})))).toMatchObject({ since: { bad: 0, of: 13 }, done: true });
    expect(progressOf(kept, many(12, () => ({ tip: 'what-attacks' }))).done).toBeUndefined();
  });
  it('does not take stricter grades for more mistakes, and counts again once the old reviews are updated', () => {
    const since = NOW - 19.5 * DAY;
    const kept = { id: 'what-attacks' as const, since, base: { bad: 2, of: 20 } };
    const graded = (before: string, tip: (i: number) => boolean) => many(40, (i) => (tip(i) ? { tip: 'what-attacks' } : {})).map((s) => ({ ...s, graded: s.playedAt > since ? 'new' : before }));
    const mixed = progressOf(kept, graded('old', (i) => i < 14 || i > 37)).text;
    expect(mixed).toContain('update them in Patterns');
    expect(mixed).not.toContain('costing you more');
    const updated = progressOf(kept, graded('new', (i) => i < 14 || i > 25)).text;
    expect(updated).toBe('Since you started on this it came up in 14 of 20 games. Before, in 14 of 20.');
  });
});

describe('the week', () => {
  const own = (ss: GameSummary[]) => ss.map((s) => ({ id: s.gameId, source: 'chesscom', timeClass: 'rapid', myColor: 'w', result: s.result, playedAt: s.playedAt, white: { name: 'me', rating: 600 }, black: { name: 'x' } })) as OwnGame[];
  const look = (ss: GameSummary[]) => weekOf({ games: own(ss), rated: [], summaries: ss, milestones: [], now: NOW });
  it('is this one once there are three games in it, else the last', () => {
    expect(look(many(3, (i) => ({ ago: i * 0.5, won: true })))).toMatchObject({ current: true, games: 3, won: 3 });
    const last = look([summary(0), ...[4, 5, 6].map((d, i) => summary(i + 1, { ago: d }))])!;
    expect(last).toMatchObject({ current: false, games: 3 });
    expect(new Date(last.from).getDay()).toBe(1);
    expect(look([summary(0)])).toBeUndefined();
  });
  it('names what cost the most', () => {
    expect(look(many(3, (i) => ({ ago: i * 0.5, high: 95 })))!.cost!.text).toBe('3 games you were winning weren’t won.');
    expect(look(many(3, (i) => ({ ago: i * 0.5, tip: 'what-attacks' })))!.cost!.text).toContain('It would have helped in 3 games.');
  });
});
