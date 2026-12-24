import Dexie from 'dexie';
import { briefOf, type GameBrief, type MyGamesSource } from '@margin/core/openings/myGames';
import type { ClassifyOutput } from '@margin/core/pipeline/passes';
import { db } from './schema';

// Kept until a game changes, so stepping through moves doesn't read the library each time.
let briefs: Promise<ReadonlyMap<string, GameBrief>> | undefined;
const listeners = new Set<() => void>();

/** Hear when games or reviews change. */
export function onLibraryChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

Dexie.on('storagemutated', (parts) => {
  const tables = new Set(Object.keys(parts).map((k) => k.split('/')[3]));
  if (tables.has('games')) briefs = undefined;
  if (tables.has('games') || tables.has('annotations')) listeners.forEach((l) => l());
});

/** The library as "My games" reads it. */
export const myGamesSource: MyGamesSource = {
  async playedAt(fenKey) {
    const from = () => db.plies.where('[fenKeyBefore+uci]').between([fenKey, Dexie.minKey], [fenKey, Dexie.maxKey]);
    // Only the index is read, one request per different move, so the first moves of a big library are quick too.
    const moves = (await from().uniqueKeys()) as unknown as [string, string][];
    const keys = await Promise.all(moves.map(([, uci]) => db.plies.where('[fenKeyBefore+uci]').equals([fenKey, uci]).primaryKeys()));
    return moves.flatMap(([, uci], i) => keys[i]!.map(([gameId, index]) => ({ gameId, index, uci })));
  },
  games: () => (briefs ??= db.games.toArray().then((games) => new Map(games.map((g) => [g.id, briefOf(g)])))),
  async grades(moves) {
    const rows = await db.annotations.bulkGet(moves.map((m) => [m.gameId, 'classify'] as [string, string]));
    return moves.map((m, i) => (rows[i]?.data as ClassifyOutput | undefined)?.moves[m.index]?.cls);
  },
};
