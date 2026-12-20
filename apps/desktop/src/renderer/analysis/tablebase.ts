import type { TablebaseResult } from '@margin/core/types';
import { fenKey } from '@margin/core/chess/position';
import { db } from '../db/schema';

/** Tablebase probe with a persistent cache; failures are not cached so they can be retried. */
export async function probeTablebaseCached(fen: string): Promise<TablebaseResult | null> {
  const key = fenKey(fen);
  const row = await db.tablebase.get(key);
  if (row) return row.result;
  const result = await window.margin.tablebase.probe(fen);
  if (result) await db.tablebase.put({ fenKey: key, result, fetchedAt: Date.now() });
  return result;
}
