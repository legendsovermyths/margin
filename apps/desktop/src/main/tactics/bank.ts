import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import type { PuzzleQuery, PuzzleBankInfo } from '@shared/ipc';
import type { Puzzle } from '@margin/core/trainer/puzzles';

const WORDS = 4; // up to 128 themes as bitmasks

/**
 * The bundled puzzle set, indexed in memory: one row per puzzle in a single
 * buffer, plus typed arrays for rating and theme bitmasks so queries scan
 * over a million puzzles in a few milliseconds. Rows are parsed only when served.
 */
export class PuzzleBank {
  private data!: Buffer;
  private starts!: Uint32Array;
  private ends!: Uint32Array;
  private ratings!: Uint16Array;
  private bits!: Uint32Array;
  private themeNames: string[] = [];
  private themeCounts: number[] = [];
  private loading: Promise<void> | null = null;
  count = 0;

  constructor(private readonly file: string) {}

  load(): Promise<void> {
    this.loading ??= this.doLoad();
    return this.loading;
  }

  private async doLoad(): Promise<void> {
    const gz = await readFile(this.file);
    const buf = gunzipSync(gz);
    const firstNl = buf.indexOf(10);
    const header = buf.subarray(0, firstNl).toString('utf8');
    this.themeNames = (header.split('\t')[1] ?? '').split(',').filter(Boolean);
    this.themeCounts = new Array(this.themeNames.length).fill(0);
    let lines = 0;
    for (let i = firstNl + 1; i < buf.length; i++) if (buf[i] === 10) lines++;
    this.starts = new Uint32Array(lines);
    this.ends = new Uint32Array(lines);
    this.ratings = new Uint16Array(lines);
    this.bits = new Uint32Array(lines * WORDS);
    let n = 0;
    let start = firstNl + 1;
    for (let i = start; i < buf.length; i++) {
      if (buf[i] !== 10) continue;
      this.starts[n] = start;
      this.ends[n] = i;
      // Fields: id fen moves rating rd pop plays themes game
      let field = 0;
      let num = 0;
      for (let j = start; j < i; j++) {
        const c = buf[j]!;
        if (c === 9) {
          if (field === 3) this.ratings[n] = num;
          if (field === 7) this.setBit(n, num);
          field++;
          num = 0;
          continue;
        }
        if (field === 3) num = num * 10 + (c - 48);
        else if (field === 7) {
          if (c === 44) {
            this.setBit(n, num);
            num = 0;
          } else num = num * 10 + (c - 48);
        }
      }
      n++;
      start = i + 1;
    }
    this.data = buf;
    this.count = n;
  }

  private setBit(row: number, theme: number) {
    this.bits[row * WORDS + (theme >> 5)]! |= 1 << (theme & 31);
    this.themeCounts[theme]!++;
  }

  info(): PuzzleBankInfo {
    let min = Infinity;
    let max = 0;
    for (let i = 0; i < this.count; i++) {
      const r = this.ratings[i]!;
      if (r < min) min = r;
      if (r > max) max = r;
    }
    return { count: this.count, minRating: min, maxRating: max, themes: this.themeNames.map((id, i) => ({ id, count: this.themeCounts[i]! })) };
  }

  private mask(themes: readonly string[]): Uint32Array | null {
    if (!themes.length) return null;
    const m = new Uint32Array(WORDS);
    for (const t of themes) {
      const i = this.themeNames.indexOf(t);
      if (i >= 0) m[i >> 5]! |= 1 << (i & 31);
    }
    return m;
  }

  private matches(row: number, lo: number, hi: number, m: Uint32Array | null): boolean {
    const r = this.ratings[row]!;
    if (r < lo || r > hi) return false;
    if (!m) return true;
    for (let w = 0; w < WORDS; w++) if (this.bits[row * WORDS + w]! & m[w]!) return true;
    return false;
  }

  /** Number of puzzles matching any of the themes within the rating range. */
  countMatching(q: PuzzleQuery): number {
    const m = this.mask(q.themes);
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.matches(i, q.minRating, q.maxRating, m)) n++;
    return n;
  }

  /** A random puzzle matching the query that is not in `exclude`. */
  next(q: PuzzleQuery): Puzzle | null {
    const m = this.mask(q.themes);
    const exclude = new Set(q.exclude ?? []);
    // Reservoir-sample a handful of candidates in one pass, then pick one not excluded.
    const K = 16;
    const picks: number[] = [];
    let seen = 0;
    for (let i = 0; i < this.count; i++) {
      if (!this.matches(i, q.minRating, q.maxRating, m)) continue;
      seen++;
      if (picks.length < K) picks.push(i);
      else {
        const j = Math.floor(Math.random() * seen);
        if (j < K) picks[j] = i;
      }
    }
    for (const row of picks.sort(() => Math.random() - 0.5)) {
      const p = this.row(row);
      if (!exclude.has(p.id)) return p;
    }
    return picks.length ? this.row(picks[0]!) : null;
  }

  private row(i: number): Puzzle {
    const [id, fen, moves, rating, rd, pop, plays, themes, game] = this.data.subarray(this.starts[i], this.ends[i]).toString('utf8').split('\t');
    return {
      id: id!,
      fen: fen!,
      moves: moves!.split(' '),
      rating: Number(rating),
      rd: Number(rd),
      popularity: Number(pop),
      plays: Number(plays),
      themes: themes ? themes.split(',').map((t) => this.themeNames[Number(t)]!) : [],
      game: game || undefined,
    };
  }
}
