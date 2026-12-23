import type { TablebaseResult } from '@margin/core/types';
import { evalKey } from '@margin/core/engine/requests';
import { db } from '../db/schema';

/** Tablebase probe with a persistent cache; failures are not cached so they can be retried. */
export async function probeTablebaseCached(fen: string): Promise<TablebaseResult | null> {
  const key = evalKey(fen);
  const row = await db.tablebase.get(key);
  if (row) return row.result;
  const result = await window.margin.tablebase.probe(fen);
  if (result) await db.tablebase.put({ fenKey: key, result, fetchedAt: Date.now() });
  return result;
}
