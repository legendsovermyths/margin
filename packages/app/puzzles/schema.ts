import type { Puzzle } from '@margin/core/trainer/puzzles';

// The phone's puzzle bank: a read-only SQLite file built from the desktop's puzzles.tsv.gz
// (apps/mobile/scripts/build-puzzle-db.mjs). This module is shared by that script (which loads it
// with Node's type stripping, so it must only use erasable TypeScript and type-only imports), the
// bank and its tests.
//
// Layout:
// - `puzzles` holds one row per puzzle, keyed by `pos`: its position when sorted by rating, so any
//   rating window is one contiguous `pos` range. FEN and moves are packed into blobs (see below);
//   a value that would not survive the round trip is stored as the original text instead.
// - `masks` holds the theme bitmasks (4 signed 32-bit words) by `pos`, apart from the wide rows,
//   so counting and sampling by theme only read ~20 bytes per puzzle.
// - `ratings` maps each rating to its `pos` range, replacing an index on rating.
// - `themes` lists theme names by bit, with how many puzzles have each.
// - `meta` holds the format version, the source file's SHA-256, the count and the rating range.

export const FORMAT_VERSION = 1;
export const WORDS = 4;

export const SCHEMA_SQL = [
  'CREATE TABLE meta (key TEXT PRIMARY KEY, value) WITHOUT ROWID',
  'CREATE TABLE themes (bit INTEGER PRIMARY KEY, name TEXT NOT NULL, count INTEGER NOT NULL)',
  'CREATE TABLE ratings (rating INTEGER PRIMARY KEY, first INTEGER NOT NULL, last INTEGER NOT NULL)',
  'CREATE TABLE puzzles (pos INTEGER PRIMARY KEY, id TEXT NOT NULL, fen BLOB NOT NULL, moves BLOB NOT NULL, rating INTEGER NOT NULL, rd INTEGER NOT NULL, popularity INTEGER NOT NULL, plays INTEGER NOT NULL, game TEXT)',
  'CREATE TABLE masks (pos INTEGER PRIMARY KEY, w0 INTEGER NOT NULL, w1 INTEGER NOT NULL, w2 INTEGER NOT NULL, w3 INTEGER NOT NULL)',
];

/** A puzzle as stored in puzzles.tsv.gz. */
export interface SourcePuzzle {
  id: string;
  fen: string;
  moves: string;
  rating: number;
  rd: number;
  popularity: number;
  plays: number;
  /** Indices into the header's theme list, strictly ascending. */
  themes: number[];
  game: string;
}

/** Theme names from the file's first line (`#themes\t<name>,<name>,...`). */
export function parseHeader(line: string): string[] {
  return (line.split('\t')[1] ?? '').split(',').filter(Boolean);
}

export function parseRow(line: string): SourcePuzzle {
  const [id, fen, moves, rating, rd, pop, plays, themes, game] = line.split('\t');
  return {
    id: id!,
    fen: fen!,
    moves: moves!,
    rating: Number(rating),
    rd: Number(rd),
    popularity: Number(pop),
    plays: Number(plays),
    themes: themes ? themes.split(',').map(Number) : [],
    game: game ?? '',
  };
}

// ---------- Packing ----------

const PIECES = 'PNBRQKpnbrqk';
const CASTLES = 'KQkq';
const PROMOS = ' qrbn';

function pushVarint(out: number[], n: number) {
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
}

function readVarint(b: Uint8Array, at: { i: number }): number {
  let n = 0;
  let mul = 1;
  for (;;) {
    const c = b[at.i++]!;
    n += (c & 0x7f) * mul;
    if (c < 0x80) return n;
    mul *= 128;
  }
}

/**
 * FEN as bytes: 8-byte occupancy (squares in FEN order, a8 first), then varints for
 * flags (side | castling << 1 | epFile+1 << 5), halfmove and fullmove, then one nibble per piece.
 * ~22 bytes against ~54 for the text. Returns null when the FEN would not round-trip.
 */
export function packFen(fen: string): Uint8Array | null {
  const parts = fen.split(' ');
  if (parts.length !== 6) return null;
  const [board, side, castling, ep, half, full] = parts as [string, string, string, string, string, string];
  const occ = new Array<number>(8).fill(0);
  const pieces: number[] = [];
  let sq = 0;
  for (const c of board) {
    if (c === '/') continue;
    if (c >= '1' && c <= '8') sq += Number(c);
    else {
      const p = PIECES.indexOf(c);
      if (p < 0 || sq > 63) return null;
      occ[sq >> 3]! |= 1 << (sq & 7);
      pieces.push(p);
      sq++;
    }
  }
  let flags = side === 'b' ? 1 : 0;
  for (const c of castling) if (CASTLES.includes(c)) flags |= 1 << (1 + CASTLES.indexOf(c));
  if (ep !== '-') flags |= (ep.charCodeAt(0) - 96) << 5;
  if (!/^\d+$/.test(half) || !/^\d+$/.test(full)) return null;
  const out = [...occ];
  pushVarint(out, flags);
  pushVarint(out, Number(half));
  pushVarint(out, Number(full));
  for (let i = 0; i < pieces.length; i += 2) out.push((pieces[i]! << 4) | (pieces[i + 1] ?? 0));
  const bytes = Uint8Array.from(out);
  return unpackFen(bytes) === fen ? bytes : null;
}

export function unpackFen(b: Uint8Array): string {
  const at = { i: 8 };
  const flags = readVarint(b, at);
  const half = readVarint(b, at);
  const full = readVarint(b, at);
  let nib = at.i * 2;
  let board = '';
  for (let rank = 0; rank < 8; rank++) {
    if (rank) board += '/';
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      if (!(b[rank]! & (1 << file))) {
        empty++;
        continue;
      }
      if (empty) board += empty;
      empty = 0;
      const byte = b[nib >> 1]!;
      board += PIECES[nib & 1 ? byte & 15 : byte >> 4];
      nib++;
    }
    if (empty) board += empty;
  }
  const side = flags & 1 ? 'b' : 'w';
  let castling = '';
  for (let i = 0; i < 4; i++) if (flags & (1 << (1 + i))) castling += CASTLES[i];
  const epFile = flags >> 5;
  const ep = epFile ? String.fromCharCode(96 + epFile) + (side === 'w' ? '6' : '3') : '-';
  return `${board} ${side} ${castling || '-'} ${ep} ${half} ${full}`;
}

/** UCI moves as 2 bytes each: from | to << 6 | promotion << 12. Null when they would not round-trip. */
export function packMoves(moves: string): Uint8Array | null {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?( [a-h][1-8][a-h][1-8][qrbn]?)*$/.test(moves)) return null;
  const list = moves.split(' ');
  const out = new Uint8Array(list.length * 2);
  list.forEach((m, i) => {
    const sq = (k: number) => m.charCodeAt(k) - 97 + (m.charCodeAt(k + 1) - 49) * 8;
    const v = sq(0) | (sq(2) << 6) | (PROMOS.indexOf(m[4] ?? ' ') << 12);
    out[i * 2] = v >> 8;
    out[i * 2 + 1] = v & 255;
  });
  return unpackMoves(out).join(' ') === moves ? out : null;
}

export function unpackMoves(b: Uint8Array): string[] {
  const sq = (s: number) => String.fromCharCode(97 + (s & 7)) + ((s >> 3) + 1);
  const out: string[] = [];
  for (let i = 0; i + 1 < b.length; i += 2) {
    const v = (b[i]! << 8) | b[i + 1]!;
    out.push(sq(v & 63) + sq((v >> 6) & 63) + (v >> 12 ? PROMOS[v >> 12] : ''));
  }
  return out;
}

/** Game paths are almost all "game/…"; that prefix is dropped. Anything else is stored behind a "/". */
export function packGame(game: string): string | null {
  if (!game) return null;
  return game.startsWith('game/') && game[5] !== '/' ? game.slice(5) : `/${game}`;
}

export function unpackGame(g: string | null): string | undefined {
  if (!g) return undefined;
  return g.startsWith('/') ? g.slice(1) : `game/${g}`;
}

// ---------- Reading rows ----------

/** Puzzle columns, selected as `p.*`-style names plus the mask words. */
export const PUZZLE_COLUMNS = 'p.id, p.fen, p.moves, p.rating, p.rd, p.popularity, p.plays, p.game, m.w0, m.w1, m.w2, m.w3';

type Cell = string | number | null | Uint8Array | ArrayBuffer;

function bytes(v: Cell): Uint8Array | null {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return null;
}

/** Theme names set in the four mask words, in bit order (which is the source file's order). */
export function themesOf(words: readonly number[], names: readonly string[]): string[] {
  const out: string[] = [];
  for (let w = 0; w < WORDS; w++) {
    const word = words[w]! >>> 0;
    if (!word) continue;
    for (let bit = 0; bit < 32; bit++) if (word & (1 << bit)) out.push(names[w * 32 + bit]!);
  }
  return out;
}

/** A row selected with PUZZLE_COLUMNS as the same `Puzzle` the desktop bank returns. */
export function toPuzzle(row: Record<string, Cell>, names: readonly string[]): Puzzle {
  const fen = bytes(row.fen!);
  const moves = bytes(row.moves!);
  return {
    id: String(row.id),
    fen: fen ? unpackFen(fen) : String(row.fen),
    moves: moves ? unpackMoves(moves) : String(row.moves).split(' '),
    rating: Number(row.rating),
    rd: Number(row.rd),
    popularity: Number(row.popularity),
    plays: Number(row.plays),
    themes: themesOf([Number(row.w0), Number(row.w1), Number(row.w2), Number(row.w3)], names),
    game: unpackGame(row.game as string | null),
  };
}

// ---------- Writing ----------

type Param = string | number | null | Uint8Array;

/** The synchronous subset of node:sqlite's DatabaseSync used to build the file. */
export interface SyncDb {
  exec(sql: string): void;
  prepare(sql: string): { run(...params: Param[]): unknown };
}

export interface BuildStats {
  count: number;
  rawFen: number;
  rawMoves: number;
}

/**
 * Creates the schema in an empty database and fills it with `rows` (sorted here by rating; ties keep
 * their order). Deterministic: the same input gives the same file. Run VACUUM afterwards for a compact file.
 */
export function writePuzzleDb(db: SyncDb, themeNames: readonly string[], rows: readonly SourcePuzzle[], sourceHash: string): BuildStats {
  if (themeNames.length > WORDS * 32) throw new Error(`too many themes: ${themeNames.length}`);
  const sorted = rows.map((r, i) => ({ r, i })).sort((a, b) => a.r.rating - b.r.rating || a.i - b.i);
  const counts = new Array<number>(themeNames.length).fill(0);
  const stats: BuildStats = { count: sorted.length, rawFen: 0, rawMoves: 0 };
  db.exec('PRAGMA page_size = 4096');
  db.exec('PRAGMA journal_mode = OFF');
  db.exec('PRAGMA synchronous = OFF');
  db.exec('BEGIN');
  for (const sql of SCHEMA_SQL) db.exec(sql);
  const putPuzzle = db.prepare('INSERT INTO puzzles VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const putMask = db.prepare('INSERT INTO masks VALUES (?, ?, ?, ?, ?)');
  const putRating = db.prepare('INSERT INTO ratings VALUES (?, ?, ?)');
  let ratingStart = 1;
  sorted.forEach(({ r }, i) => {
    const pos = i + 1;
    const words = new Array<number>(WORDS).fill(0);
    let prev = -1;
    for (const t of r.themes) {
      if (!(t > prev && t < themeNames.length)) throw new Error(`puzzle ${r.id}: theme indices must be ascending and known (${r.themes})`);
      words[t >> 5]! |= 1 << (t & 31);
      counts[t]!++;
      prev = t;
    }
    const fen = packFen(r.fen);
    const moves = packMoves(r.moves);
    if (!fen) stats.rawFen++;
    if (!moves) stats.rawMoves++;
    putPuzzle.run(pos, r.id, fen ?? r.fen, moves ?? r.moves, r.rating, r.rd, r.popularity, r.plays, packGame(r.game));
    putMask.run(pos, words[0]! | 0, words[1]! | 0, words[2]! | 0, words[3]! | 0);
    const next = sorted[i + 1];
    if (!next || next.r.rating !== r.rating) {
      putRating.run(r.rating, ratingStart, pos);
      ratingStart = pos + 1;
    }
  });
  const putTheme = db.prepare('INSERT INTO themes VALUES (?, ?, ?)');
  themeNames.forEach((name, i) => putTheme.run(i, name, counts[i]!));
  const putMeta = db.prepare('INSERT INTO meta VALUES (?, ?)');
  const meta: [string, string | number][] = [
    ['format', FORMAT_VERSION],
    ['source_sha256', sourceHash],
    ['count', sorted.length],
    ['min_rating', sorted[0]?.r.rating ?? 0],
    ['max_rating', sorted.at(-1)?.r.rating ?? 0],
  ];
  for (const [k, v] of meta) putMeta.run(k, v);
  db.exec('COMMIT');
  return stats;
}
