export type SqlValue = string | number | null | Uint8Array;

export interface SqlResult {
  rows: Record<string, SqlValue>[];
  rowsAffected: number;
}

export interface SqlExecutor {
  execute(sql: string, params?: SqlValue[]): Promise<SqlResult>;
}

/**
 * The SQLite surface Margin uses: op-sqlite on the phone, node:sqlite in tests.
 * Statements inside `transaction` run atomically; a thrown error rolls back.
 */
export interface SqlDb extends SqlExecutor {
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}
