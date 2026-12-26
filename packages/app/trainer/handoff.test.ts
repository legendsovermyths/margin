import { expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_RATING } from '@margin/core/trainer/glicko2';
import type { Puzzle } from '@margin/core/trainer/puzzles';
import { fakeCloud } from '../db/fakeCloud';
import { nodeSqlDb } from '../db/nodeSql';
import { SqlStore } from '../db/sqlStore';
import { SyncEngine } from '../sync/engine';
import { Daily } from './daily';
import { PuzzleSession } from './session';
import { PuzzleSource } from './source';

const line = { fen: '5rk1/1p3ppp/pq3b2/8/8/1P1Q1N2/P4PPP/3R2K1 w - - 2 27', moves: ['d3d6', 'f8d8', 'd6d8', 'f6d8'], rating: 1460, rd: 75, popularity: 96, plays: 37953 };

async function device(server: SupabaseClient, name: string, now: () => number) {
  const store = await SqlStore.open(nodeSqlDb(), { now });
  const engine = new SyncEngine(store, server, 'u', { read: async () => ({}), apply: async () => undefined });
  let online = true;
  const sync = async () => void (online && (await engine.sync()));
  let n = 0;
  const source = new PuzzleSource({
    attempts: () => store.allAttempts(),
    reviews: () => store.allPuzzleReviews(),
    games: () => store.allGames(),
    summaries: () => store.summaries(),
    review: async () => ({ plies: [], annotations: [] }),
    rating: async () => DEFAULT_RATING,
    // Each device would choose differently.
    nextPuzzle: async (q): Promise<Puzzle> => ({ ...line, id: `${name}${++n}`, themes: q.themes }),
    extend: async (p) => p,
    load: (k) => store.getMeta(k),
    save: (k, v, at) => store.keep(k, v, at),
    sync,
  });
  const daily = new Daily(source, now);
  /** The Tactics screen, opened: a session that goes to the puzzle you are on. */
  const open = async () => {
    const session = new PuzzleSession({
      addAttempt: (a) => store.addAttempt(a),
      getReview: (id) => store.getPuzzleReview(id),
      putReview: (r) => store.putPuzzleReview(r),
      deleteReview: (id) => store.deletePuzzleReview(id),
      saveRating: async () => {},
      feedback: () => {},
    });
    await daily.prepare();
    const pick = (await daily.next({ short: false }))!;
    session.start(pick.puzzle, pick.opts);
    return { session, id: pick.puzzle.id };
  };
  return { daily, open, sync, store, offline: (yes: boolean) => (online = !yes) };
}
/** Until the opponent has moved. */
const ready = (s: PuzzleSession) => expect.poll(() => s.getState().status, { timeout: 3000 }).toBe('solving');

it('a session moves from the iPad to the phone at the same move, and back', async () => {
  let clock = new Date(2026, 11, 23, 9, 0).getTime();
  const server = fakeCloud();
  const ipad = await device(server, 'ipad', () => ++clock);
  const phone = await device(server, 'phone', () => ++clock);

  // Half of the first puzzle on the iPad, after a miss.
  const a = await ipad.open();
  await ready(a.session);
  a.session.move('g8h8');
  await expect.poll(() => a.session.getState().wrongShown, { timeout: 3000 }).toBe(false);
  a.session.move('f8d8');
  await ready(a.session);
  a.session.dispose();
  await ipad.sync();

  // The phone has the same puzzle at the second move.
  await phone.sync();
  const b = await phone.open();
  expect(b.id).toBe(a.id);
  expect(b.session.getState()).toMatchObject({ status: 'solving', step: 3, failed: true, playedSan: ['Rd8'] });
  b.session.move('f6d8');
  expect(b.session.getState().status).toBe('failed');
  await b.session.settled;
  const second = await phone.open();
  expect(second.id).not.toBe(a.id);
  await phone.sync();

  // And the iPad carries on with the phone's next one.
  await ipad.sync();
  expect(await ipad.daily.today()).toMatchObject({ done: 1, started: true });
  expect((await ipad.open()).id).toBe(second.id);
  expect(await ipad.store.allAttempts()).toHaveLength(1);
});

it('a list made offline gives way to the one already begun', async () => {
  let clock = new Date(2026, 11, 23, 9, 0).getTime();
  const server = fakeCloud();
  const ipad = await device(server, 'ipad', () => ++clock);
  const phone = await device(server, 'phone', () => ++clock);
  const a = await ipad.open();
  await expect.poll(() => ipad.daily.today().then((t) => t.started)).toBe(true);
  await ipad.sync();

  clock += 3_600_000;
  phone.offline(true);
  await phone.daily.prepare();
  phone.offline(false);
  await phone.sync();
  await ipad.sync();
  expect((await phone.daily.next({ short: false }))!.puzzle.id).toBe(a.id);
  expect((await ipad.daily.next({ short: false }))!.puzzle.id).toBe(a.id);
});
