import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { buildGame, parsePgnGames } from '../chess/pgn';
import { phaseAccuracy } from '../maths/accuracy';
import { winPctFromCp } from '../maths/winprob';
import { dividePhases, phaseOf } from '../phase/divider';
import { playFacts } from '../play/play';
import { MEASURES, measuresOf, type MeasureId } from '../play/measures';
import type { TimeClass } from '../types';
import { HERE } from './engine';

/**
 * What players at each level do, for the comparisons in "How you play". Reads
 * a Lichess database (CC0) from standard input and measures each side of every
 * analysed game just as the apps measure yours:
 *
 *   curl -s https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst | zstd -dc | npx vite-node packages/core/bench/peers.ts
 *
 * It stops by itself once every level has enough. These are games somebody
 * asked an analysis for, which may not be quite like all games.
 */
const BANDS = [800, 1000, 1200, 1400, 1600, 1800, 2000, 2200];
const CLASSES = ['bullet', 'blitz', 'rapid'] as const;
const ENOUGH = Number(process.env.PEERS_ENOUGH) || 4000;
const MINUTES = Number(process.env.PEERS_MINUTES) || 25;

interface Sum { n: number; sum: number; sq: number }
const cells = new Map<string, { sides: number; by: Partial<Record<MeasureId, Sum>> }>();
const cell = (c: TimeClass, band: number) => {
  const k = `${c} ${band}`;
  if (!cells.has(k)) cells.set(k, { sides: 0, by: {} });
  return cells.get(k)!;
};
const bandOf = (r: number) => BANDS.find((b) => Math.abs(r - b) <= 100);
const wants = (r: number, c: string) => {
  const b = bandOf(r);
  return b !== undefined && cell(c as TimeClass, b).sides < ENOUGH;
};
const speed = (tc: string) => {
  const m = /^(\d+)\+(\d+)$/.exec(tc);
  if (!m) return undefined;
  const s = Number(m[1]) + 40 * Number(m[2]);
  return s < 30 ? undefined : s < 180 ? 'bullet' : s < 480 ? 'blitz' : s < 1500 ? 'rapid' : undefined;
};

/** White's winning chances from the evaluations in the moves; undefined when some are missing. */
function winsOf(movetext: string, plies: number, mated: boolean, last: 'w' | 'b'): number[] | undefined {
  const evals = [...movetext.matchAll(/\[%eval (#?-?[\d.]+)\]/g)].map((m) => m[1]!);
  if (evals.length < plies - (mated ? 1 : 0)) return undefined;
  const out = evals.slice(0, plies).map((e) => (e[0] === '#' ? (e[1] === '-' ? 0 : 100) : winPctFromCp(Number(e) * 100)));
  if (out.length < plies) out.push(last === 'w' ? 100 : 0);
  return [winPctFromCp(15), ...out];
}

let head: Record<string, string> = {};
let games = 0;
const t0 = Date.now();

function take(movetext: string): void {
  const c = speed(head.TimeControl ?? '');
  const [w, b] = [Number(head.WhiteElo), Number(head.BlackElo)];
  if (!c || !movetext.includes('%eval') || Math.abs(w - b) > 200 || !(wants(w, c) || wants(b, c)) || /BOT/.test(`${head.WhiteTitle ?? ''}${head.BlackTitle ?? ''}`)) return;
  const pgn = `${Object.entries(head).map(([k, v]) => `[${k} "${v}"]`).join('\n')}\n\n${movetext}\n`;
  const [parsed] = parsePgnGames(pgn);
  if (!parsed || parsed.error || parsed.moves.length < 10) return;
  const { game, plies } = buildGame(parsed, { source: 'pgn', pgn });
  const wins = winsOf(movetext, plies.length, plies.at(-1)!.san.endsWith('#'), plies.at(-1)!.color);
  const play = wins && playFacts(plies, wins);
  if (!wins || !play) return;
  games++;
  const d = dividePhases([game.initialFen, ...plies.map((p) => p.fenAfter)]);
  const movers = plies.map((p) => p.color);
  const acc = (['opening', 'middlegame', 'endgame'] as const).map((ph) => phaseAccuracy({ winsWhite: wins, movers }, (i) => phaseOf(i, d) === ph));
  for (const color of ['w', 'b'] as const) {
    const r = color === 'w' ? w : b;
    if (!wants(r, c)) continue;
    const at = cell(c, bandOf(r)!);
    at.sides++;
    const v = measuresOf({
      myColor: color, result: game.result, termination: game.termination === 'Time forfeit' ? 'on time' : plies.at(-1)!.san.endsWith('#') ? 'won by checkmate' : 'won by resignation', timeClass: c, play,
      baseMs: game.timeControl.baseSec * 1000 + 40_000 * game.timeControl.incSec,
      accuracyByPhase: { opening: { w: acc[0]!.white, b: acc[0]!.black }, middlegame: { w: acc[1]!.white, b: acc[1]!.black }, endgame: { w: acc[2]!.white, b: acc[2]!.black } },
    });
    for (const id of MEASURES) {
      const x = v[id];
      if (x === undefined) continue;
      const s = (at.by[id] ??= { n: 0, sum: 0, sq: 0 });
      s.n++;
      s.sum += x;
      s.sq += x * x;
    }
  }
}

function save(): void {
  const out: Record<string, Record<string, Record<string, [number, number]>>> = {};
  for (const c of CLASSES) {
    for (const band of BANDS) {
      const at = cells.get(`${c} ${band}`);
      if (!at || at.sides < 300) continue;
      const row: Record<string, [number, number]> = {};
      for (const [id, s] of Object.entries(at.by)) {
        if (s.n < 100) continue;
        const mean = s.sum / s.n;
        row[id] = [Number(mean.toFixed(3)), Number(Math.sqrt(Math.max(0, s.sq / s.n - mean * mean)).toFixed(3))];
      }
      (out[c] ??= {})[band] = row;
    }
  }
  writeFileSync(resolve(HERE, '../play/peers.json'), `${JSON.stringify(out)}\n`);
  console.log(`${games} games, ${Math.round((Date.now() - t0) / 60_000)} min`);
  for (const [k, v] of [...cells].sort()) console.log(k.padEnd(14), v.sides);
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  if (line.startsWith('[')) {
    if (line.startsWith('[Event ')) head = {};
    const m = /^\[(\w+) "(.*)"\]$/.exec(line);
    if (m) head[m[1]!] = m[2]!;
  } else if (line.startsWith('1.')) {
    try {
      take(line);
    } catch {
      // A game that doesn't parse says nothing about anyone.
    }
    const full = CLASSES.every((c) => BANDS.slice(1, 7).every((b) => cell(c, b).sides >= ENOUGH));
    if (full || Date.now() - t0 > MINUTES * 60_000) break;
  }
}
save();
process.exit(0);
