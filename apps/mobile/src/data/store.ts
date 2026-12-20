import { randomUUID } from 'expo-crypto';
import { SqlStore } from '@margin/app/db/sqlStore';
import { openSqlDb } from './sql';

let opening: Promise<SqlStore> | null = null;

/** The phone's database (games, reviews, puzzles, studies, caches and the sync outbox). */
export function getStore(): Promise<SqlStore> {
  opening ??= SqlStore.open(openSqlDb('margin.db'), { uuid: randomUUID });
  return opening;
}
