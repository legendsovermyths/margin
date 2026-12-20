import type { EngineEval, Game, Ply } from '@margin/core/types';
import type { AnnotationStore } from '@margin/core/pipeline/types';
import { db, type AnnotationRow } from './schema';

export async function saveGames(items: { game: Game; plies: Ply[] }[]): Promise<number> {
  let added = 0;
  await db.transaction('rw', db.games, db.plies, async () => {
    for (const { game, plies } of items) {
      const existing = await db.games.get(game.id);
      if (existing) {
        // Keep analysis state; refresh identity fields that may have been missing.
        if (!existing.myColor && game.myColor) await db.games.update(game.id, { myColor: game.myColor });
        continue;
      }
      await db.games.add(game);
      await db.plies.bulkPut(plies);
      added++;
    }
  });
  return added;
}

export async function loadGame(id: string): Promise<{ game: Game; plies: Ply[] } | undefined> {
  const game = await db.games.get(id);
  if (!game) return undefined;
  const plies = await db.plies.where('gameId').equals(id).sortBy('index');
  return { game, plies };
}

export async function deleteGame(id: string): Promise<void> {
  await db.transaction('rw', [db.games, db.plies, db.annotations, db.gameSummary, db.explanations], async () => {
    await db.games.delete(id);
    await db.plies.where('gameId').equals(id).delete();
    await db.annotations.where('gameId').equals(id).delete();
    await db.gameSummary.delete(id);
    await db.explanations.where('gameId').equals(id).delete();
  });
}

export const annotationStore: AnnotationStore = {
  async load(gameId, passId) {
    const row = await db.annotations.get([gameId, passId]);
    return row ? { stamp: row.stamp, data: row.data } : undefined;
  },
  async save(gameId, passId, version, stamp, data) {
    const row: AnnotationRow = { gameId, passId, passVersion: version, stamp, data, createdAt: Date.now() };
    await db.annotations.put(row);
  },
};

export async function loadAnnotations(gameId: string): Promise<Record<string, unknown>> {
  const rows = await db.annotations.where('gameId').equals(gameId).toArray();
  return Object.fromEntries(rows.map((r) => [r.passId, r.data]));
}

/** A cached evaluation that is at least as thorough as requested. */
export function satisfies(ev: EngineEval, want: { nodes?: number; depth?: number; multipv: number; version: string }): boolean {
  if (ev.terminal) return true;
  if (ev.engine !== 'stockfish' || ev.version !== want.version) return false;
  if (ev.multipv < want.multipv) return false;
  if (want.nodes && (ev.limits.nodes ?? 0) < want.nodes) return false;
  if (want.depth && ev.depth < want.depth) return false;
  return true;
}

export async function cachedEvals(fenKeys: string[]): Promise<Map<string, EngineEval[]>> {
  const rows = await db.positions.bulkGet(fenKeys);
  const out = new Map<string, EngineEval[]>();
  rows.forEach((r) => r && out.set(r.fenKey, r.evals));
  return out;
}

export async function storeEval(fenKey: string, ev: EngineEval): Promise<void> {
  await db.transaction('rw', db.positions, async () => {
    const row = await db.positions.get(fenKey);
    const evals = (row?.evals ?? []).filter((e) => !(e.version === ev.version && JSON.stringify(e.limits) === JSON.stringify(ev.limits)));
    evals.push(ev);
    // Keep the three most thorough evaluations per position.
    evals.sort((a, b) => (b.limits.nodes ?? b.depth * 1e5) - (a.limits.nodes ?? a.depth * 1e5));
    await db.positions.put({ fenKey, evals: evals.slice(0, 3) });
  });
}
