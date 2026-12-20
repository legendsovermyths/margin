import * as SQLite from 'expo-sqlite';
import type { SqlDb, SqlExecutor, SqlValue } from '@margin/app/db/sql';

const READS = /^\s*(select|with|pragma\s+\w+\s*$)/i;

function executor(db: SQLite.SQLiteDatabase): SqlExecutor {
  return {
    async execute(sql, params: SqlValue[] = []) {
      if (READS.test(sql) || /\breturning\b/i.test(sql)) {
        return { rows: await db.getAllAsync<Record<string, SqlValue>>(sql, params), rowsAffected: 0 };
      }
      const r = await db.runAsync(sql, params);
      return { rows: [], rowsAffected: r.changes };
    },
  };
}

/** SqlDb over expo-sqlite. Transactions are exclusive, so nothing else writes in between. */
export function openSqlDb(name: string): SqlDb {
  const db = SQLite.openDatabaseSync(name);
  db.execSync('PRAGMA journal_mode = WAL');
  return {
    ...executor(db),
    async transaction(fn) {
      let out!: Awaited<ReturnType<typeof fn>>;
      await db.withExclusiveTransactionAsync(async (txn) => {
        out = await fn(executor(txn));
      });
      return out;
    },
  };
}
