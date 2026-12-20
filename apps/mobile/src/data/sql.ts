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

/**
 * SqlDb over one expo-sqlite connection. Every statement and transaction runs
 * in turn through one queue, so a transaction never interleaves with other
 * statements and never needs a second connection (which would lock the file).
 */
export function openSqlDb(name: string): SqlDb {
  const db = SQLite.openDatabaseSync(name);
  db.execSync('PRAGMA journal_mode = WAL');
  const conn = executor(db);
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task);
    queue = run.catch(() => undefined);
    return run;
  };
  return {
    execute: (sql, params) => enqueue(() => conn.execute(sql, params)),
    transaction: (fn) =>
      enqueue(async () => {
        await db.execAsync('BEGIN IMMEDIATE');
        try {
          const out = await fn(conn);
          await db.execAsync('COMMIT');
          return out;
        } catch (e) {
          await db.execAsync('ROLLBACK');
          throw e;
        }
      }),
  };
}
