import { describe, expect, it } from 'vitest';
import type { Game, Ply } from '@margin/core/types';
import { nodeSqlDb } from './nodeSql';
import { SqlStore } from './sqlStore';

const game = (id: string, extra: Partial<Game> = {}): Game =>
  ({ id, source: 'pgn', sourceId: id, pgn: '1. e4 *', playedAt: 1, importedAt: 1, white: { name: 'W' }, black: { name: 'B' }, result: '*', ...extra }) as Game;
const ply = (gameId: string, index: number): Ply => ({ gameId, index }) as Ply;

async function store() {
  let t = 1000;
  let n = 0;
  const s = await SqlStore.open(nodeSqlDb(), { now: () => ++t, uuid: () => `u${++n}` });
  return s;
}

describe('SqlStore', () => {
  it('queues local changes to synced data in the same transaction, and not pulled ones', async () => {
    const s = await store();
    let changes = 0;
    s.onLocalChange = () => changes++;
    await s.saveGames([{ game: game('g1'), plies: [ply('g1', 0), ply('g1', 1)] }]);
    await s.markAnalysed('g1', undefined, 'fast');
    await s.putStudy({ id: 'st', name: 'x', createdAt: 1, updatedAt: 2, chapters: [] });
    const a = await s.addAttempt({ puzzleId: 'p', at: 5, puzzleRating: 1500, themes: [], solved: true, assisted: false, timeMs: 1, rated: true, puzzle: {} as never, source: 'bank' });
    expect(a.uid).toBe('u1');
    expect((await s.outboxBatch(10)).map((o) => o.key).sort()).toEqual(['game_reviews:g1', 'games:g1', 'puzzle_attempts:u1', 'studies:st']);
    expect(changes).toBe(4);

    await s.remotePutGame(game('g2'), [ply('g2', 0)]);
    await s.remotePutStudy({ id: 'st2', name: 'y', createdAt: 1, updatedAt: 2, chapters: [] });
    await s.remoteAddAttempt({ ...a, uid: 'other' });
    expect(await s.outboxCount()).toBe(4);
    expect(changes).toBe(4);
    expect((await s.allAttempts()).map((x) => x.uid)).toEqual(['u1', 'other']);
  });

  it('a known game only gains a missing colour', async () => {
    const s = await store();
    expect(await s.saveGames([{ game: game('g'), plies: [] }])).toBe(1);
    expect(await s.saveGames([{ game: game('g', { myColor: 'w' }), plies: [] }])).toBe(0);
    expect((await s.getGame('g'))?.myColor).toBe('w');
  });

  it('deleting a game removes everything derived from it and queues both rows', async () => {
    const s = await store();
    await s.saveGames([{ game: game('g'), plies: [ply('g', 0)] }]);
    await s.annotationStore.save('g', 'engine', 1, 's', { evals: [] });
    await s.markAnalysed('g', { gameId: 'g' } as never, 'fast');
    await s.outboxSent(await s.outboxBatch(10));
    await s.deleteGame('g');
    expect(await s.getGame('g')).toBeUndefined();
    expect(await s.plies('g')).toEqual([]);
    expect(await s.annotations('g')).toEqual([]);
    expect(await s.summaries()).toEqual([]);
    expect((await s.outboxBatch(10)).map((o) => o.key).sort()).toEqual(['game_reviews:g', 'games:g']);
  });

  it("finds the library's moves from a position, by index, with their grades", async () => {
    const s = await store();
    const at = (gameId: string, index: number, uci: string) => ({ gameId, index, uci, fenKeyBefore: 'start' }) as Ply;
    await s.saveGames([{ game: game('g1', { myColor: 'w' }), plies: [at('g1', 0, 'e2e4'), ply('g1', 1)] }]);
    expect((await s.myGames.games()).size).toBe(1);
    await s.saveGames([{ game: game('g2'), plies: [at('g2', 0, 'd2d4')] }]);
    await s.annotationStore.save('g1', 'classify', 1, 's', { moves: [{ cls: 'mistake' }] });
    const played = await s.myGames.playedAt('start');
    expect(played).toEqual([{ gameId: 'g2', index: 0, uci: 'd2d4' }, { gameId: 'g1', index: 0, uci: 'e2e4' }]);
    expect(await s.myGames.grades(played)).toEqual([undefined, 'mistake']);
    // A game imported later is known at once.
    expect((await s.myGames.games()).get('g2')).toMatchObject({ id: 'g2' });
  });

  it('only removes sent changes that did not change again', async () => {
    const s = await store();
    await s.putStudy({ id: 'st', name: 'a', createdAt: 1, updatedAt: 2, chapters: [] });
    const sent = await s.outboxBatch(10);
    await s.putStudy({ id: 'st', name: 'b', createdAt: 1, updatedAt: 3, chapters: [] });
    await s.outboxSent(sent);
    expect(await s.outboxCount()).toBe(1);
    await s.outboxPut([{ key: 'studies:st', table: 'studies', id: 'st', at: 1 }], { keepWaiting: true });
    expect((await s.outboxGet('studies:st'))!.at).toBeGreaterThan(1);
  });

  it('stamps puzzle reviews changed here, keeps the cloud stamp for pulled ones', async () => {
    const s = await store();
    await s.putPuzzleReview({ puzzleId: 'p', step: 0, dueAt: 9 });
    expect((await s.getPuzzleReview('p'))?.updatedAt).toBeGreaterThan(1000);
    await s.remotePutPuzzleReview({ puzzleId: 'p', step: 1, dueAt: 10, updatedAt: 7 });
    expect((await s.getPuzzleReview('p'))?.updatedAt).toBe(7);
  });

  it('keeps the three most thorough evaluations of a position', async () => {
    const s = await store();
    const ev = (nodes: number) => ({ engine: 'stockfish', version: '19', depth: 10, multipv: 3, limits: { nodes }, lines: [] }) as never;
    for (const n of [100, 400, 200, 300]) await s.storeEval('k', ev(n));
    await s.storeEval('k', ev(300));
    const got = (await s.cachedEvals(['k', 'missing'])).get('k')!;
    expect(got.map((e) => e.limits.nodes)).toEqual([400, 300, 200]);
  });

  it('opens an existing database without migrating it again', async () => {
    const db = nodeSqlDb();
    const s1 = await SqlStore.open(db);
    await s1.putMeta('x', { a: 1 });
    const s2 = await SqlStore.open(db);
    expect(await s2.getMeta('x')).toEqual({ a: 1 });
  });

  it('forgets saved evaluations that ignored the 50-move counter, and keeps everything else', async () => {
    const db = nodeSqlDb();
    const s1 = await SqlStore.open(db);
    const ev = { engine: 'stockfish', version: '19', depth: 10, multipv: 3, limits: { nodes: 1 }, lines: [] } as never;
    await s1.storeEval('k', ev);
    await s1.saveGames([{ game: game('g'), plies: [ply('g', 0)] }]);
    await db.execute("INSERT INTO tablebase VALUES ('k', '{}')");
    await db.execute("DELETE FROM meta WHERE key = 'cache.keys'");
    const s2 = await SqlStore.open(db);
    expect((await s2.cachedEvals(['k'])).size).toBe(0);
    expect((await db.execute('SELECT * FROM tablebase')).rows).toEqual([]);
    expect((await s2.getGame('g'))?.id).toBe('g');
    expect(await s2.plies('g')).toHaveLength(1);
    // Only once: what is saved from now on stays.
    await s2.storeEval('k 0', ev);
    expect((await (await SqlStore.open(db)).cachedEvals(['k 0'])).size).toBe(1);
  });

  it('reports the tables each committed change wrote, once per transaction', async () => {
    const s = await store();
    const seen: string[][] = [];
    s.subscribe((t) => seen.push([...t].sort()));
    await s.saveGames([{ game: game('g'), plies: [ply('g', 0)] }]);
    await s.remotePutStudy({ id: 'st', name: 'x', createdAt: 1, updatedAt: 2, chapters: [] });
    await s.getGame('g');
    expect(seen).toEqual([['games', 'outbox', 'plies'], ['studies']]);
  });

  it('takes concurrent writes from a review, tactics and sync without interleaving transactions', async () => {
    const s = await store();
    const ev = (n: number) => ({ engine: 'stockfish', version: '19', depth: 10, multipv: 3, limits: { nodes: n }, lines: [] }) as never;
    await Promise.all([
      s.saveGames([{ game: game('g'), plies: [ply('g', 0), ply('g', 1)] }]),
      ...Array.from({ length: 40 }, (_, i) => s.storeEval(`k${i % 7}`, ev(100 + i))),
      ...Array.from({ length: 10 }, (_, i) => s.annotationStore.save('g', `p${i}`, 1, 's', { i })),
      ...Array.from({ length: 10 }, (_, i) => s.addAttempt({ puzzleId: `p${i}`, at: i, puzzleRating: 1500, themes: [], solved: true, assisted: false, timeMs: 1, rated: true, puzzle: {} as never, source: 'bank' })),
      s.markAnalysed('g', undefined, 'fast'),
      s.remotePutStudy({ id: 'st', name: 'x', createdAt: 1, updatedAt: 2, chapters: [] }),
    ]);
    expect(await s.annotations('g')).toHaveLength(10);
    expect(await s.allAttempts()).toHaveLength(10);
    expect((await s.cachedEvals(['k0'])).get('k0')).toHaveLength(3);
    expect((await s.getGame('g'))?.analysedWith).toBe('fast');
  });
});
