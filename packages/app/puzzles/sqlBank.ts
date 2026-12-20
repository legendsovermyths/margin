import type { Puzzle } from '@margin/core/trainer/puzzles';
import type { SqlExecutor } from '../db/sql';
import { PUZZLE_COLUMNS, WORDS, toPuzzle } from './schema';
import type { PuzzleBankInfo, PuzzleQuery } from './types';

/** Random probes per round before falling back to listing every match (see `next`). */
const PROBE_ROUNDS = [64, 1024];

/**
 * The bundled puzzle set as a read-only SQLite file (see ./schema.ts), with the same answers as the
 * desktop's in-memory PuzzleBank. Puzzles are stored in rating order, so a rating window is a
 * contiguous `pos` range and theme filters only scan the narrow `masks` table.
 */
export class SqlPuzzleBank {
  private names: Promise<string[]> | null = null;
  private infoCache: Promise<PuzzleBankInfo> | null = null;

  constructor(private readonly db: SqlExecutor) {}

  private themeNames(): Promise<string[]> {
    this.names ??= this.db.execute('SELECT name FROM themes ORDER BY bit').then((r) => r.rows.map((row) => String(row.name)));
    return this.names;
  }

  info(): Promise<PuzzleBankInfo> {
    this.infoCache ??= (async () => {
      const meta = await this.db.execute("SELECT key, value FROM meta WHERE key IN ('count', 'min_rating', 'max_rating')");
      const m = Object.fromEntries(meta.rows.map((r) => [String(r.key), Number(r.value)]));
      const themes = await this.db.execute('SELECT name, count FROM themes ORDER BY bit');
      return {
        count: m.count ?? 0,
        minRating: m.min_rating ?? 0,
        maxRating: m.max_rating ?? 0,
        themes: themes.rows.map((r) => ({ id: String(r.name), count: Number(r.count) })),
      };
    })();
    return this.infoCache;
  }

  /** Number of puzzles matching any of the themes within the rating range. */
  async count(q: PuzzleQuery): Promise<number> {
    const range = await this.range(q);
    const cond = await this.condition(q.themes);
    if (!range || cond === false) return 0;
    if (cond === null) return range[1] - range[0] + 1;
    const r = await this.db.execute(`SELECT count(*) AS n FROM masks WHERE pos BETWEEN ? AND ? AND (${cond})`, range);
    return Number(r.rows[0]?.n ?? 0);
  }

  /**
   * A uniformly random puzzle among the matches not in `exclude`; if every match is excluded, a random
   * match (as on the desktop); null when nothing matches.
   *
   * Rejection sampling first: random positions in the rating range are checked against the theme mask and
   * `exclude`, and the first that passes (in the order drawn) is a uniform pick. Only when matches are
   * rare does it list every match in the range and pick among them.
   */
  async next(q: PuzzleQuery): Promise<Puzzle | null> {
    const range = await this.range(q);
    const cond = await this.condition(q.themes);
    if (!range || cond === false) return null;
    const [lo, hi] = range;
    const exclude = new Set(q.exclude ?? []);
    const random = () => lo + Math.floor(Math.random() * (hi - lo + 1));
    if (cond === null && !exclude.size) return this.puzzleAt(random());

    const select = (where: string) =>
      exclude.size
        ? `SELECT m.pos AS pos, p.id AS id FROM masks m JOIN puzzles p ON p.pos = m.pos WHERE ${where}${cond ? ` AND (${cond})` : ''}`
        : `SELECT pos FROM masks m WHERE ${where}${cond ? ` AND (${cond})` : ''}`;
    for (const n of PROBE_ROUNDS) {
      const probes = Array.from({ length: n }, random);
      const r = await this.db.execute(select(`m.pos IN (${[...new Set(probes)].join(',')})`));
      const ok = new Set(r.rows.filter((row) => !exclude.has(String(row.id))).map((row) => Number(row.pos)));
      const hit = probes.find((p) => ok.has(p));
      if (hit !== undefined) return this.puzzleAt(hit);
    }

    const r = await this.db.execute(select('m.pos BETWEEN ? AND ?'), range);
    if (!r.rows.length) return null;
    const fresh = r.rows.filter((row) => !exclude.has(String(row.id)));
    const pool = fresh.length ? fresh : r.rows;
    return this.puzzleAt(Number(pool[Math.floor(Math.random() * pool.length)]!.pos));
  }

  /** The `pos` range holding ratings within the query's window, or null if empty. */
  private async range(q: PuzzleQuery): Promise<[number, number] | null> {
    const r = await this.db.execute('SELECT min(first) AS lo, max(last) AS hi FROM ratings WHERE rating BETWEEN ? AND ?', [q.minRating, q.maxRating]);
    const row = r.rows[0];
    return row && row.lo !== null && row.hi !== null ? [Number(row.lo), Number(row.hi)] : null;
  }

  /**
   * SQL testing the mask words for any of `themes`: null for no themes (everything matches), false
   * when none of them exist (nothing matches), as in the desktop bank.
   */
  private async condition(themes: readonly string[]): Promise<string | null | false> {
    if (!themes.length) return null;
    const names = await this.themeNames();
    const words = new Array<number>(WORDS).fill(0);
    for (const t of themes) {
      const i = names.indexOf(t);
      if (i >= 0) words[i >> 5]! |= 1 << (i & 31);
    }
    // Words are stored as signed 32-bit; ANDing the sign-extended values is non-zero exactly when the low 32 bits overlap.
    const terms = words.flatMap((w, i) => (w ? [`(w${i} & ${w | 0}) != 0`] : []));
    return terms.length ? terms.join(' OR ') : false;
  }

  private async puzzleAt(pos: number): Promise<Puzzle | null> {
    const [names, r] = await Promise.all([
      this.themeNames(),
      this.db.execute(`SELECT ${PUZZLE_COLUMNS} FROM puzzles p JOIN masks m ON m.pos = p.pos WHERE p.pos = ?`, [pos]),
    ]);
    const row = r.rows[0];
    return row ? toPuzzle(row, names) : null;
  }
}
