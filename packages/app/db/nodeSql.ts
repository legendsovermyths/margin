import type * as NodeSqlite from 'node:sqlite';
import type { SqlDb, SqlExecutor, SqlValue } from './sql';

// Loaded at run time: bundlers (Vite) drop the `node:` prefix, and `sqlite` only exists with it.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof NodeSqlite;

/** SqlDb over Node's built-in SQLite, for tests and build scripts. */
export function nodeSqlDb(path = ':memory:', opts: { readOnly?: boolean } = {}): SqlDb & { close(): void } {
  const db = new DatabaseSync(path, { readOnly: opts.readOnly ?? false });
  const exec: SqlExecutor = {
    async execute(sql, params = []) {
      const stmt = db.prepare(sql);
      if (/^\s*(select|with|pragma)/i.test(sql) || /\breturning\b/i.test(sql)) {
        const rows = stmt.all(...(params as never[])) as Record<string, SqlValue>[];
        return { rows, rowsAffected: 0 };
      }
      const r = stmt.run(...(params as never[]));
      return { rows: [], rowsAffected: Number(r.changes) };
    },
  };
  // One queue for statements and transactions, as on the phone: a transaction
  // never interleaves with other statements.
  let chain: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = chain.then(task);
    chain = run.catch(() => undefined);
    return run;
  };
  return {
    execute: (sql, params) => enqueue(() => exec.execute(sql, params)),
    transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return enqueue(async () => {
        db.exec('BEGIN');
        try {
          const out = await fn(exec);
          db.exec('COMMIT');
          return out;
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      });
    },
    close: () => db.close(),
  };
}
