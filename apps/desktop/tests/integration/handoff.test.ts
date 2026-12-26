import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import type { Kept } from '@margin/core/sync/records';
import { fakeCloud } from '@margin/app/db/fakeCloud';
import { nodeSqlDb } from '@margin/app/db/nodeSql';
import { SqlStore } from '@margin/app/db/sqlStore';
import { SyncEngine } from '@margin/app/sync/engine';
import { MarginDB } from '../../src/renderer/db/schema';
import { dexieSyncStore } from '../../src/renderer/sync/store';
import { installTracking, keep } from '../../src/renderer/sync/tracking';

const settings = { read: async () => ({}), apply: async () => undefined };

it('the Mac and the phone hand today’s list to each other', async () => {
  const server = fakeCloud();
  const db = new MarginDB('handoff');
  const phone = await SqlStore.open(nodeSqlDb());
  let changes = 0;
  // Begun before signing in: it goes up with the first sync.
  await keep(db, 'tactics.today', { day: 'd', step: 1 }, 100);
  installTracking(db, () => changes++);
  const mac = new SyncEngine(dexieSyncStore(db), server, 'u', settings);
  const ios = new SyncEngine(phone, server, 'u', settings);
  await mac.seed();
  await mac.sync();
  await ios.sync();
  expect(await phone.getMeta<Kept>('tactics.today')).toEqual({ at: 100, value: { day: 'd', step: 1 } });

  await phone.keep('tactics.today', { day: 'd', step: 3 }, 200);
  await ios.sync();
  await mac.sync();
  expect((await db.meta.get('tactics.today'))!.value).toEqual({ at: 200, value: { day: 'd', step: 3 } });
  // What was pulled isn't sent back.
  expect(await db.outbox.count()).toBe(0);
  expect(changes).toBe(0);

  await keep(db, 'tactics.today', { day: 'd', step: 5 }, 300);
  expect(changes).toBe(1);
  await mac.sync();
  await ios.sync();
  expect((await phone.getMeta<Kept>('tactics.today'))!.at).toBe(300);
});
