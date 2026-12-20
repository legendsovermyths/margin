import { Asset } from 'expo-asset';
import * as SQLite from 'expo-sqlite';
import { SqlPuzzleBank } from '@margin/app/puzzles/sqlBank';
import type { SqlValue } from '@margin/app/db/sql';

let opening: Promise<SqlPuzzleBank> | null = null;

/**
 * The 1.1M-puzzle bank, opened where it ships inside the app. The file is
 * read-only there, so it is never copied (that would double its 96 MB).
 */
export function getPuzzleBank(): Promise<SqlPuzzleBank> {
  opening ??= (async () => {
    const [asset] = await Asset.loadAsync(require('../../assets/puzzles/puzzles.db'));
    const uri = asset!.localUri!;
    const path = decodeURI(uri.replace(/^file:\/\//, ''));
    const dir = path.slice(0, path.lastIndexOf('/'));
    const name = path.slice(path.lastIndexOf('/') + 1);
    const db = SQLite.openDatabaseSync(name, {}, dir);
    return new SqlPuzzleBank({
      async execute(sql, params: SqlValue[] = []) {
        return { rows: await db.getAllAsync<Record<string, SqlValue>>(sql, params), rowsAffected: 0 };
      },
    });
  })().catch((e) => {
    opening = null;
    throw e;
  });
  return opening;
}
