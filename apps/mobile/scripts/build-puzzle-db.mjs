#!/usr/bin/env node
/* global process, console, performance */
// Builds the phone's puzzle bank, assets/puzzles/puzzles.db, from the desktop's
// resources/puzzles/puzzles.tsv.gz. The schema lives in packages/app/puzzles/schema.ts, loaded
// through Node's type stripping (on by default from Node 22.18; older 22.x need --experimental-strip-types).
//
//   node scripts/build-puzzle-db.mjs [--force] [--src <tsv.gz>] [--out <db>]
//
// Skips the build when the existing file was built from the same source with the same format.
// The output is deterministic for a given input and SQLite version, and is a plain rollback-journal
// file (no WAL) that can be opened read-only.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { FORMAT_VERSION, parseHeader, parseRow, writePuzzleDb } from '../../../packages/app/puzzles/schema.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const src = opt('--src', join(root, '..', 'desktop', 'resources', 'puzzles', 'puzzles.tsv.gz'));
const out = opt('--out', join(root, 'assets', 'puzzles', 'puzzles.db'));
const force = args.includes('--force');

const t0 = performance.now();
const gz = readFileSync(src);
const hash = createHash('sha256').update(gz).digest('hex');

function existingStamp() {
  if (!existsSync(out)) return null;
  try {
    const db = new DatabaseSync(out, { readOnly: true });
    try {
      const rows = db.prepare("SELECT key, value FROM meta WHERE key IN ('format', 'source_sha256')").all();
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

const stamp = existingStamp();
if (!force && stamp && stamp.format === FORMAT_VERSION && stamp.source_sha256 === hash) {
  console.log(`${relative(process.cwd(), out)} is up to date (source ${hash.slice(0, 12)}); use --force to rebuild`);
  process.exit(0);
}

const text = gunzipSync(gz).toString('utf8');
const lines = text.split('\n');
const themes = parseHeader(lines[0] ?? '');
const rows = [];
for (let i = 1; i < lines.length; i++) if (lines[i]) rows.push(parseRow(lines[i]));
const tParsed = performance.now();

mkdirSync(dirname(out), { recursive: true });
const tmp = `${out}.tmp`;
rmSync(tmp, { force: true });
const db = new DatabaseSync(tmp);
const stats = writePuzzleDb(db, themes, rows, hash);
const tWritten = performance.now();
db.exec('ANALYZE');
db.exec('VACUUM');
db.close();
renameSync(tmp, out);
const tDone = performance.now();

const size = statSync(out).size;
const outHash = createHash('sha256').update(readFileSync(out)).digest('hex');
const s = (ms) => `${(ms / 1000).toFixed(1)} s`;
console.log(`${relative(process.cwd(), out)}: ${stats.count} puzzles, ${themes.length} themes, ${(size / 1024 / 1024).toFixed(1)} MB`);
console.log(`  stored as text (not packable): ${stats.rawFen} FENs, ${stats.rawMoves} move lists`);
console.log(`  read+parse ${s(tParsed - t0)}, insert ${s(tWritten - tParsed)}, analyze+vacuum ${s(tDone - tWritten)}, total ${s(tDone - t0)}`);
console.log(`  sha256 ${outHash}`);
