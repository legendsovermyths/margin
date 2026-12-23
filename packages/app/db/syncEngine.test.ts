import { expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { nodeSqlDb } from './nodeSql';
import { SqlStore } from './sqlStore';
import { SyncEngine } from '../sync/engine';

/** Just enough of Supabase for the engine: upserts are kept, and tables can be missing. */
function server(missing: Set<string>) {
  const rows = new Map<string, Record<string, unknown>[]>();
  const from = (table: string) => {
    const error = missing.has(table) ? { code: 'PGRST205', message: `Could not find the table 'public.${table}'` } : null;
    const q = {
      select: () => q,
      eq: () => q,
      gte: () => q,
      order: () => q,
      range: async () => ({ data: error ? null : (rows.get(table) ?? []), error }),
      upsert: async (up: Record<string, unknown>[]) => {
        if (!error) rows.set(table, [...(rows.get(table) ?? []), ...up]);
        return { error };
      },
    };
    return q;
  };
  return { rows, client: { from } as unknown as SupabaseClient };
}

it('syncs everything else while the server lacks a later table, and catches up once it has it', async () => {
  const missing = new Set(['study_review']);
  const { rows, client } = server(missing);
  const store = await SqlStore.open(nodeSqlDb());
  const engine = new SyncEngine(store, client, 'u', { read: async () => ({}), apply: async () => undefined });
  await store.putStudyReview({ id: 'r', studyId: 's', chapterId: 'c', kind: 'recall', fenKey: 'k', step: 0, dueAt: 5 });
  await store.putStudy({ id: 's', name: 'S', createdAt: 1, updatedAt: 1, chapters: [] });

  await engine.sync();
  expect(rows.get('studies')).toHaveLength(1);
  expect((await store.outboxBatch(9)).map((o) => o.key)).toEqual(['study_review:r']);

  missing.clear();
  await engine.sync();
  expect(rows.get('study_review')).toMatchObject([{ id: 'r', deleted: false }]);
  expect(await store.outboxCount()).toBe(0);

  // Deleting the study takes its schedule along, on the server too.
  await store.deleteStudy('s');
  await engine.push();
  expect(rows.get('study_review')!.at(-1)).toMatchObject({ id: 'r', deleted: true });
  expect(await store.allStudyReviews()).toEqual([]);

  // Any other table missing is still an error.
  missing.add('studies');
  await expect(engine.sync()).rejects.toThrow('studies');
});
