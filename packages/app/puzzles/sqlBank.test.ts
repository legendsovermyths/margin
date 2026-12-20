import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type * as NodeSqlite from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Puzzle } from '@margin/core/trainer/puzzles';
import type { SqlExecutor, SqlValue } from '../db/sql';
import { nodeSqlDb } from '../db/nodeSql';
import { PUZZLE_COLUMNS, packFen, packMoves, parseHeader, parseRow, toPuzzle, unpackFen, unpackMoves, writePuzzleDb } from './schema';
import type { SourcePuzzle } from './schema';
import { SqlPuzzleBank } from './sqlBank';
import type { PuzzleBankInfo, PuzzleQuery } from './types';

// Loaded at run time: Vite drops the `node:` prefix, and `sqlite` only exists with it.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof NodeSqlite;

/** An executor over a synchronous in-memory database (nodeSqlDb opens its own). */
function executor(db: NodeSqlite.DatabaseSync): SqlExecutor {
  return {
    async execute(sql, params = []) {
      return { rows: db.prepare(sql).all(...(params as never[])) as Record<string, SqlValue>[], rowsAffected: 0 };
    },
  };
}

// 70 themes so masks span three words; bit 31 exercises the sign of the stored words.
const NAMES = Array.from({ length: 70 }, (_, i) => `t${i}`);
Object.assign(NAMES, { 0: 'fork', 1: 'pin', 31: 'skewer', 40: 'mate', 69: 'endgame' });
const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const row = (id: string, rating: number, themes: number[], extra: Partial<SourcePuzzle> = {}): SourcePuzzle => ({
  id,
  fen: FEN,
  moves: 'f1c4 g8f6 d2d3',
  rating,
  rd: 75,
  popularity: 90,
  plays: 1000,
  themes,
  game: `game/abcdefgh/black#${rating}`,
  ...extra,
});
const ROWS: SourcePuzzle[] = [
  row('p1500', 1500, [0]),
  row('p0800', 800, [1, 40]),
  row('p1200', 1200, [0, 31]),
  row('p1201', 1200, [31]),
  row('p2000', 2000, [40, 69]),
  row('p1600', 1600, []),
  row('p0900', 900, [69], { game: '' }),
  row('p1700', 1700, [1], { fen: '8/8/8/8/8/8/8/K6k w AHah - 0 1', moves: 'a1a2 0000' }),
  row('p1400', 1400, [0, 1], { fen: 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 300', moves: 'e5f6 g7g6 f6g7 h7h6 g7h8q' }),
];

describe('puzzle packing', () => {
  it('round-trips FENs and moves, and refuses what it cannot', () => {
    for (const fen of [FEN, '8/8/8/8/8/8/8/8 b - - 0 1', 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1', '4k3/8/8/8/8/8/8/4K3 w - - 99 1000']) {
      expect(unpackFen(packFen(fen)!)).toBe(fen);
    }
    expect(packFen('8/8/8/8/8/8/8/K6k w AHah - 0 1')).toBeNull();
    expect(packFen('8/8/8/8/8/8/8/K6k w - e3 0 1')).toBeNull(); // ep square on the wrong rank for the side to move
    expect(unpackMoves(packMoves('e2e4 e7e8q a7a8n h2h1r')!)).toEqual(['e2e4', 'e7e8q', 'a7a8n', 'h2h1r']);
    expect(packMoves('e2e4 0000')).toBeNull();
    expect(packMoves('')).toBeNull();
  });

  it('parses source lines like the desktop bank', () => {
    expect(parseHeader('#themes\ta,b,c')).toEqual(['a', 'b', 'c']);
    expect(parseRow('x\tf\te2e4 e7e5\t1500\t75\t-3\t10\t\t')).toEqual({ id: 'x', fen: 'f', moves: 'e2e4 e7e5', rating: 1500, rd: 75, popularity: -3, plays: 10, themes: [], game: '' });
  });
});

describe('SqlPuzzleBank', () => {
  const db = new DatabaseSync(':memory:');
  writePuzzleDb(db, NAMES, ROWS, 'test');
  const bank = new SqlPuzzleBank(executor(db));
  const q = (themes: string[], minRating = 0, maxRating = 4000, exclude?: string[]): PuzzleQuery => ({ themes, minRating, maxRating, exclude });

  it('reports the set', async () => {
    const info = await bank.info();
    expect(info.count).toBe(ROWS.length);
    expect([info.minRating, info.maxRating]).toEqual([800, 2000]);
    expect(info.themes.map((t) => t.id)).toEqual(NAMES);
    expect(info.themes.find((t) => t.id === 'fork')!.count).toBe(3);
    expect(info.themes.find((t) => t.id === 't5')!.count).toBe(0);
  });

  it('counts with the desktop semantics: any theme, inclusive ratings, empty = all, unknown = none', async () => {
    expect(await bank.count(q([]))).toBe(9);
    expect(await bank.count(q([], 1200, 1500))).toBe(4);
    expect(await bank.count(q([], 1201, 1499))).toBe(1);
    expect(await bank.count(q([], 1600, 1500))).toBe(0);
    expect(await bank.count(q(['fork']))).toBe(3);
    expect(await bank.count(q(['fork', 'pin']))).toBe(5);
    expect(await bank.count(q(['skewer']))).toBe(2);
    expect(await bank.count(q(['skewer', 'endgame']))).toBe(4);
    expect(await bank.count(q(['endgame'], 0, 1000))).toBe(1);
    expect(await bank.count(q(['nope']))).toBe(0);
    expect(await bank.count(q(['nope', 'mate']))).toBe(2);
    expect(await bank.count(q(['t5']))).toBe(0);
  });

  it('serves puzzles exactly as stored, including unpackable FENs and moves and missing games', async () => {
    const draws = new Map<string, Puzzle>();
    for (let i = 0; i < 300; i++) {
      const p = (await bank.next(q([])))!;
      draws.set(p.id, p);
    }
    expect(draws.size).toBe(ROWS.length);
    for (const r of ROWS) {
      expect(draws.get(r.id)).toStrictEqual({
        id: r.id,
        fen: r.fen,
        moves: r.moves.split(' '),
        rating: r.rating,
        rd: r.rd,
        popularity: r.popularity,
        plays: r.plays,
        themes: r.themes.map((t) => NAMES[t]),
        game: r.game || undefined,
      });
    }
  });

  it('samples uniformly among matches not excluded, and falls back to an excluded match', async () => {
    const tally = async (query: PuzzleQuery, n: number) => {
      const seen = new Map<string, number>();
      for (let i = 0; i < n; i++) {
        const p = await bank.next(query);
        seen.set(p!.id, (seen.get(p!.id) ?? 0) + 1);
      }
      return seen;
    };
    const any = await tally(q(['fork', 'pin']), 2500);
    expect([...any.keys()].sort()).toEqual(['p0800', 'p1200', 'p1400', 'p1500', 'p1700']);
    for (const n of any.values()) expect(n).toBeGreaterThan(380); // 500 expected each

    const ex = await tally(q(['fork', 'pin'], 0, 4000, ['p1200', 'p1500', 'p0800']), 1000);
    expect([...ex.keys()].sort()).toEqual(['p1400', 'p1700']);
    expect((await tally(q(['fork'], 1400, 1500, ['p1400']), 50)).get('p1500')).toBe(50);
    expect([...(await tally(q(['fork'], 0, 4000, ['p1200', 'p1400', 'p1500']), 200)).keys()].sort()).toEqual(['p1200', 'p1400', 'p1500']);
    expect(await bank.next(q(['nope']))).toBeNull();
    expect(await bank.next(q(['mate'], 900, 1900))).toBeNull();
    expect(await bank.next(q([], 1800, 1900))).toBeNull();
  });
});

// ---------- Against the desktop bank on the real data ----------

const repo = resolve(__dirname, '../../..');
const dbFile = resolve(repo, 'apps/mobile/assets/puzzles/puzzles.db');
const gzFile = resolve(repo, 'apps/desktop/resources/puzzles/puzzles.tsv.gz');

interface DesktopBank {
  count: number;
  load(): Promise<void>;
  info(): PuzzleBankInfo;
  countMatching(q: PuzzleQuery): number;
  next(q: PuzzleQuery): Puzzle | null;
}
interface DesktopInternals {
  data: Buffer;
  starts: Uint32Array;
  row(i: number): Puzzle;
}

const QUERIES: PuzzleQuery[] = [
  { themes: [], minRating: 0, maxRating: 4000 },
  { themes: [], minRating: 1400, maxRating: 1600 },
  { themes: [], minRating: 440, maxRating: 440 },
  { themes: [], minRating: 2700, maxRating: 4000 },
  { themes: [], minRating: 1601, maxRating: 1599 },
  { themes: ['fork'], minRating: 0, maxRating: 4000 },
  { themes: ['fork', 'pin'], minRating: 1400, maxRating: 1600 },
  { themes: ['mateIn2'], minRating: 1000, maxRating: 1200 },
  { themes: ['underPromotion'], minRating: 0, maxRating: 4000 },
  { themes: ['underPromotion'], minRating: 1500, maxRating: 1700 },
  { themes: ['zugzwang'], minRating: 2200, maxRating: 4000 },
  { themes: ['xRayAttack', 'zugzwang'], minRating: 0, maxRating: 4000 },
  { themes: ['vukovicMate', 'triangleMate', 'swallowstailMate'], minRating: 0, maxRating: 4000 },
  { themes: ['advancedPawn'], minRating: 800, maxRating: 1000 },
  { themes: ['endgame', 'middlegame', 'opening'], minRating: 1200, maxRating: 2000 },
  { themes: ['mate', 'crushing', 'advantage', 'equality'], minRating: 0, maxRating: 4000 },
  { themes: ['short', 'long', 'veryLong', 'oneMove'], minRating: 1900, maxRating: 2100 },
  { themes: ['superGM', 'masterVsMaster'], minRating: 0, maxRating: 4000 },
  { themes: ['enPassant', 'castling'], minRating: 1000, maxRating: 2500 },
  { themes: ['notATheme'], minRating: 0, maxRating: 4000 },
  { themes: ['notATheme', 'pin'], minRating: 1500, maxRating: 1500 },
  { themes: ['doubleBishopMate'], minRating: 2400, maxRating: 4000 },
];
const label = (q: PuzzleQuery) => `${q.themes.join('+') || '(all)'} ${q.minRating}-${q.maxRating}`;
const matches = (p: Puzzle, q: PuzzleQuery) => p.rating >= q.minRating && p.rating <= q.maxRating && (!q.themes.length || p.themes.some((t) => q.themes.includes(t)));

describe.skipIf(!existsSync(dbFile) || !existsSync(gzFile))('SqlPuzzleBank on the full set, against the desktop bank', () => {
  let desktop: DesktopBank;
  let internals: DesktopInternals;
  const byId = new Map<string, number>();
  const sqlDb = existsSync(dbFile) ? nodeSqlDb(dbFile, { readOnly: true }) : null;
  const bank = new SqlPuzzleBank(sqlDb!);
  const desktopRow = (id: string) => internals.row(byId.get(id)!);

  beforeAll(async () => {
    const path = resolve(repo, 'apps/desktop/src/main/tactics/bank.ts');
    const { PuzzleBank } = (await import(/* @vite-ignore */ path)) as { PuzzleBank: new (file: string) => DesktopBank };
    desktop = new PuzzleBank(gzFile);
    await desktop.load();
    internals = desktop as unknown as DesktopInternals;
    for (let i = 0; i < desktop.count; i++) {
      const s = internals.starts[i]!;
      byId.set(internals.data.toString('latin1', s, internals.data.indexOf(9, s)), i);
    }
  }, 120_000);
  afterAll(() => sqlDb?.close());

  it('has the same info', async () => {
    expect(await bank.info()).toEqual(desktop.info());
  });

  it('counts the same for varied queries', async () => {
    const out: string[] = [];
    for (const q of QUERIES) {
      const want = desktop.countMatching(q);
      expect(await bank.count(q), label(q)).toBe(want);
      out.push(`${label(q).padEnd(52)} ${want}`);
    }
    console.log(`counts (sql = desktop):\n${out.join('\n')}`);
  });

  it('serves only matches, each identical to the desktop row', async () => {
    for (const q of QUERIES) {
      const n = desktop.countMatching(q);
      for (let i = 0; i < 15; i++) {
        const p = await bank.next(q);
        if (!n) {
          expect(p, label(q)).toBeNull();
          break;
        }
        expect(matches(p!, q), `${label(q)} ${p!.id}`).toBe(true);
        expect(p).toStrictEqual(desktopRow(p!.id));
      }
    }
  });

  it('avoids excluded puzzles until every match is excluded', async () => {
    const q: PuzzleQuery = { themes: ['doubleBishopMate'], minRating: 0, maxRating: 4000 };
    const all = await sqlDb!.execute(
      `SELECT p.id AS id FROM masks m JOIN puzzles p ON p.pos = m.pos WHERE ${(await bank['condition'](q.themes)) as string}`,
    );
    const ids = all.rows.map((r) => String(r.id));
    expect(ids.length).toBe(desktop.countMatching(q));
    const keep = ids[Math.floor(ids.length / 2)]!;
    for (let i = 0; i < 5; i++) expect((await bank.next({ ...q, exclude: ids.filter((id) => id !== keep) }))!.id).toBe(keep);
    expect(ids).toContain((await bank.next({ ...q, exclude: ids }))!.id);
  });

  it('stores every puzzle exactly as the desktop parses it', async () => {
    const names = (await bank.info()).themes.map((t) => t.id);
    const step = 100_000;
    let n = 0;
    const bad: string[] = [];
    for (let lo = 1; lo <= desktop.count; lo += step) {
      const r = await sqlDb!.execute(`SELECT ${PUZZLE_COLUMNS} FROM puzzles p JOIN masks m ON m.pos = p.pos WHERE p.pos BETWEEN ? AND ?`, [lo, lo + step - 1]);
      for (const row of r.rows) {
        const p = toPuzzle(row, names);
        if (!isDeepStrictEqual(p, desktopRow(p.id))) bad.push(p.id);
        n++;
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
    expect(n).toBe(desktop.count);
  }, 120_000);

  it('answers quickly, with and without a 5000-puzzle exclude list', async () => {
    const time = async (f: () => Promise<unknown>, reps = 9) => {
      const ms: number[] = [];
      for (let i = 0; i < reps; i++) {
        const t0 = performance.now();
        await f();
        ms.push(performance.now() - t0);
      }
      return ms.sort((a, b) => a - b)[reps >> 1]!;
    };
    const cases: PuzzleQuery[] = [
      { themes: [], minRating: 0, maxRating: 4000 },
      { themes: ['fork', 'pin'], minRating: 1400, maxRating: 1600 },
      { themes: ['fork'], minRating: 0, maxRating: 4000 },
      { themes: ['mate', 'crushing', 'advantage', 'equality'], minRating: 0, maxRating: 4000 },
      { themes: ['underPromotion'], minRating: 0, maxRating: 4000 },
      { themes: ['vukovicMate', 'triangleMate', 'swallowstailMate'], minRating: 0, maxRating: 4000 },
      { themes: ['zugzwang'], minRating: 2200, maxRating: 4000 },
    ];
    const matchIds = async (q: PuzzleQuery) => {
      const cond = (await bank['condition'](q.themes)) as string | null;
      const r = await sqlDb!.execute(
        `SELECT p.id AS id FROM masks m JOIN puzzles p ON p.pos = m.pos WHERE p.rating BETWEEN ? AND ?${cond ? ` AND (${cond})` : ''}`,
        [q.minRating, q.maxRating],
      );
      return r.rows.map((row) => String(row.id));
    };
    const lines: string[] = [];
    for (const q of cases) {
      // The worst case for exclusion: 5000 of the query's own matches (or all of them, if fewer).
      const ids = await matchIds(q);
      const seen = ids.length <= 5000 ? ids : Array.from({ length: 5000 }, (_, i) => ids[Math.floor((i * ids.length) / 5000)]!);
      const exclude = seen.length >= 5000 ? seen : [...seen, ...[...byId.keys()].slice(0, 5000 - seen.length)];
      const count = await time(() => bank.count(q));
      const next = await time(() => bank.next(q));
      const nextEx = await time(async () => {
        const p = await bank.next({ ...q, exclude });
        if (seen.length >= 5000) expect(exclude).not.toContain(p!.id);
      });
      lines.push(`${label(q).padEnd(52)} count ${count.toFixed(1)} ms, next ${next.toFixed(1)} ms, next excluding ${exclude.length} ${nextEx.toFixed(1)} ms`);
      expect(Math.max(count, next, nextEx), label(q)).toBeLessThan(100);
    }
    console.log(`median timings:\n${lines.join('\n')}`);
  }, 300_000);
});
