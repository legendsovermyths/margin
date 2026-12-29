import { describe, expect, it } from 'vitest';
import { readStats } from '../net/chesscom';
import type { GameSummary } from '../pipeline/passes/summary';
import { freshMilestone, milestones, standing } from './milestones';
import { formLine, overviewOf } from './overview';
import { hasAll, mainClass, ratedGames, type ChesscomStats, type OwnGame } from './ratings';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 1, 12);

/** Your rapid games as White, one a day: [rating after, result, opponent's rating after]. */
function games(xs: [number, 1 | 0 | 0.5, number?][], o: Partial<OwnGame> = {}): OwnGame[] {
  return xs.map(([rating, score, theirs = rating], i) => ({
    id: `g${i}`, source: 'chesscom', timeClass: 'rapid', rated: true, myColor: 'w', playedAt: T0 + i * DAY,
    white: { name: 'me', rating }, black: { name: `them${i}`, rating: theirs }, result: score === 1 ? '1-0' : score === 0 ? '0-1' : '1/2-1/2', ...o,
  }));
}
/** Ten games that go up and down around a rating, so it has settled. */
const settled = (at: number): [number, 1 | 0][] => Array.from({ length: 10 }, (_, i) => [at + (i % 2 ? 0 : 8), i % 2 ? 0 : 1]);
/** What chess.com says when these are all your games. */
const counted = (xs: OwnGame[], best?: number): ChesscomStats => ({ at: T0 + 400 * DAY, games: { rapid: xs.length }, ...(best ? { best: { rapid: { rating: best, at: T0 } } } : {}) });
const of = (xs: OwnGame[], summaries: GameSummary[] = [], chesscom = counted(xs)) => milestones(ratedGames(xs), xs, summaries, chesscom);
const kinds = (ms: { kind: string }[]) => [...new Set(ms.map((m) => m.kind))].sort();

describe('ratings read from games', () => {
  it('works out what both players were rated before the game, not after', () => {
    // chess.com writes 608 against 592 into a game that began at 600 against 600.
    const [, second] = ratedGames(games([[600, 0], [608, 1, 592]]));
    expect(second).toMatchObject({ before: 600, theirs: 600, change: 8, rating: 608 });
  });
  it('knows nothing about the ratings before a gap, and leaves casual games out', () => {
    expect(ratedGames(games([[600, 0], [900, 1]]))[1]!.before).toBeUndefined();
    expect(ratedGames(games([[600, 1]], { rated: false }))).toEqual([]);
    expect(ratedGames(games([[600, 1]], { source: 'pgn' }))).toEqual([]);
  });
  it('takes the speed played most lately as the main one', () => {
    const old = games([[1, 1], [1, 1], [1, 1]], { timeClass: 'blitz' });
    const now = games([[1, 1], [1, 1]]).map((g, i) => ({ ...g, id: `n${i}`, playedAt: T0 + 200 * DAY }));
    expect(mainClass(ratedGames([...old, ...now]), T0 + 201 * DAY)).toBe('rapid');
  });
});

describe('milestones', () => {
  it('waits for the rating to settle, then tells a new peak and a hundred passed', () => {
    const all = of(games([[400, 1], [480, 1], ...settled(580), [590, 1], [604, 1]]));
    expect(all.filter((m) => m.kind === 'peak' || m.kind === 'hundred').map((m) => [m.kind, m.title])).toEqual([['hundred', 'Past 600'], ['peak', '590']]);
    expect(all.find((m) => m.kind === 'hundred')!.text).toBe('604 in rapid: the first time you’ve been over 600, up from 400 in 13 days.');
  });
  it('does not tell a peak that was only equalled', () => {
    expect(of(games([...settled(580), [588, 1]])).some((m) => m.kind === 'peak')).toBe(false);
  });
  it('tells a streak once, at its full length', () => {
    const wins = (n: number): [number, 1][] => Array.from({ length: n }, () => [500, 1]);
    const streaks = of(games([...wins(6), [500, 0], ...wins(5), [500, 0], ...wins(8)])).filter((m) => m.kind === 'streak');
    expect(streaks.map((m) => m.title)).toEqual(['8 wins in a row', '6 wins in a row']);
  });
  it('measures the strongest win by the rating they sat down with', () => {
    const best = of(games([...settled(600), [592, 0, 700], [600, 1, 640]])).filter((m) => m.kind === 'best-win');
    expect(best.map((m) => m.title)).toEqual(['Beat a 648']);
  });
  it('keeps one of each record in a list, and every hundred', () => {
    const list = standing(of(games([...settled(580), [595, 1], [605, 1], [615, 1]])));
    expect(list.filter((m) => m.kind === 'peak').map((m) => m.title)).toEqual(['615']);
    expect(list.some((m) => m.title === 'Past 600')).toBe(true);
  });
  it('claims no first or best while games are missing', () => {
    const xs = games([...settled(1390), [1396, 1, 1390], [1404, 1, 1450], ...Array.from({ length: 5 }, (): [number, 1] => [1412, 1])]);
    const partial = { ...counted(xs, 1612), games: { rapid: 900 } };
    expect(kinds(of(xs, [], partial))).toEqual(['streak']);
    expect(of(xs, [], partial)[0]!.text).toMatch(/^You won \d rapid games one after another\.$/);
    expect(kinds(milestones(ratedGames(xs), xs, []))).toEqual(['streak']);
    // chess.com's own best says this one is it.
    expect(of(xs, [], { ...partial, best: { rapid: { rating: 1412, at: T0 } } }).find((m) => m.kind === 'peak')!.title).toBe('1412');
    expect(kinds(of(xs))).toContain('hundred');
  });
  it('counts a first win in an opening only when every game before it was reviewed', () => {
    const xs = games([[500, 0], [500, 0], [500, 1], [500, 0], [500, 1]]);
    const review = (g: OwnGame) => ({ gameId: g.id, opening: 'Caro-Kann Defense', accuracy: {}, plyCount: 60 }) as unknown as GameSummary;
    expect(of(xs, xs.map(review)).filter((m) => m.kind === 'opening').map((m) => m.gameId)).toEqual(['g2']);
    expect(of(xs, xs.filter((g) => g.id !== 'g2').map(review)).some((m) => m.kind === 'opening')).toBe(false);
  });
  it('greets with fresh news once, and prefers yesterday’s peak to last week’s hundred', () => {
    const now = T0 + 20 * DAY;
    const m = (id: string, ago: number, weight: number) => ({ id, kind: 'peak' as const, gameId: id, at: now - ago * DAY, title: id, text: '', short: '', weight });
    const all = [m('peak', 1, 8), m('hundred', 6, 10), m('old', 30, 10)];
    expect(freshMilestone(all, undefined, now)?.id).toBe('peak');
    expect(freshMilestone(all, now - DAY, now)).toBeUndefined();
    expect(freshMilestone([all[2]!], undefined, now)).toBeUndefined();
  });
});

describe('one speed at a glance', () => {
  it('counts the run, the record and the change over a month', () => {
    const o = overviewOf(ratedGames(games([[500, 1], [510, 1], [502, 0], [494, 0]])), 'rapid', T0 + 4 * DAY)!;
    expect(o).toMatchObject({ rating: 494, won: 2, lost: 2, run: -2, change: { by: -6, days: 4 }, form: [1, 1, 0, 0] });
  });
  it('trusts chess.com for a peak in games that were never fetched', () => {
    const rated = ratedGames(games([...settled(600), [600, 0]]));
    const stats = readStats({ chess_rapid: { last: { rating: 600 }, best: { rating: 720, date: 1 }, record: { win: 30, loss: 20, draw: 1 } }, tactics: { highest: { rating: 1088 } } }, 5);
    expect(stats).toMatchObject({ best: { rapid: { rating: 720, at: 1000 } }, games: { rapid: 51 }, puzzles: 1088 });
    expect(hasAll(rated, { ...stats, at: T0 + 20 * DAY }, 'rapid')).toBe(false);
    expect(overviewOf(rated, 'rapid', T0 + 11 * DAY, stats)!.peak!.rating).toBe(720);
  });
  it('says nothing about a highest rating it can’t know', () => {
    const falling = ratedGames(games([[900, 0], [892, 0], [884, 1], [876, 0]]));
    expect(overviewOf(falling, 'rapid', T0 + 5 * DAY)!.peak).toBeUndefined();
    const o = overviewOf(falling, 'rapid', T0 + 5 * DAY, { at: T0, best: { rapid: { rating: 876, at: T0 } } })!;
    expect(formLine(o)).toBeUndefined();
  });
  it('never cheers after losses, and says what is useful', () => {
    const o = { timeClass: 'rapid' as const, rating: 600, peak: { rating: 610, at: 0 }, won: 20, drawn: 0, lost: 20, form: [], points: [] };
    expect(formLine({ ...o, run: -3 }, 2)).toBe('3 losses in a row, and you were winning in 2 of them. The chances are there.');
    expect(formLine({ ...o, run: -4 })).toContain('A break often helps');
    expect(formLine({ ...o, run: 1 })).toBe('10 points from your highest rapid rating.');
  });
});
