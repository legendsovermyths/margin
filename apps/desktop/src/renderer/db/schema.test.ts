import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import type { PositionRecord } from '@margin/core/types';
import { MarginDB, clearOldCaches } from './schema';

it('empties the evaluation and tablebase caches once when their keys change', async () => {
  const position = (fenKey: string) => ({ fenKey, evals: [] }) as unknown as PositionRecord;
  const db = new MarginDB('cache-keys');
  await db.positions.put(position('old'));
  await db.tablebase.put({ fenKey: 'old' } as never);
  await db.games.put({ id: 'g' } as never);
  await clearOldCaches(db);
  expect(await db.positions.count()).toBe(0);
  expect(await db.tablebase.count()).toBe(0);
  expect(await db.games.count()).toBe(1);
  await db.positions.put(position('new 0'));
  await clearOldCaches(db);
  expect(await db.positions.count()).toBe(1);
  db.close();
});
