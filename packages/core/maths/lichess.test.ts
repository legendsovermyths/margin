import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parsePgnGames } from '../chess/pgn';
import { dividePhases, phaseOf } from '../phase/divider';
import type { EngineEval } from '../types';
import { gameAccuracy, phaseAccuracy } from './accuracy';
import { accuracyWinWhite } from './winprob';

interface LichessGame {
  id: string;
  moves: string;
  /** Lichess's evaluation after each move: centipawns, or "#n" (0: mate on the board). */
  evals: (number | string)[];
  white: [accuracy: number, byPhase: Record<string, number> | null];
  black: [accuracy: number, byPhase: Record<string, number> | null];
  division: { middle?: number; end?: number } | null;
}

// Lichess's own numbers for 297 of its games (bench/data, from its public API).
const games = JSON.parse(gunzipSync(readFileSync(resolve(__dirname, '../bench/data/lichess-accuracy.json.gz'))).toString()) as LichessGame[];
/** Lichess rounds to whole points, and its evaluation of the starting position (here +0.15) isn't in the data. */
const ROUNDING = 0.6;

const evalOf = (e: number | string, whiteMoved: boolean): EngineEval => {
  const mate = typeof e === 'string' ? Number(e.slice(1)) || (whiteMoved ? 1 : -1) : undefined;
  return { engine: '', version: '', limits: {}, multipv: 1, depth: 0, lines: [{ rank: 1, pvUci: [], ...(mate !== undefined ? { mateWhite: mate } : { cpWhite: e as number }) }] };
};

describe('Lichess parity', () => {
  it(`gives Lichess's accuracy, phases included, for ${games.length} games`, () => {
    const wrong: string[] = [];
    for (const g of games) {
      const [parsed] = parsePgnGames(g.moves.split(' ').map((m, i) => (i % 2 ? m : `${i / 2 + 1}. ${m}`)).join(' '));
      const d = dividePhases([parsed!.initialFen, ...parsed!.moves.map((m) => m.fenAfter)]);
      if (d.middlegameStart !== g.division?.middle || d.endgameStart !== g.division?.end) wrong.push(`${g.id} phases ${JSON.stringify(d)}, Lichess ${JSON.stringify(g.division)}`);
      const winsWhite = [evalOf(15, false), ...g.evals.map((e, i) => evalOf(e, i % 2 === 0))].map(accuracyWinWhite);
      const input = { winsWhite, movers: g.evals.map((_, i) => (i % 2 ? 'b' : 'w') as 'w' | 'b') };
      const all = gameAccuracy(input);
      for (const side of ['white', 'black'] as const) {
        const [accuracy, byPhase] = g[side];
        if (Math.abs(all[side]! - accuracy) > ROUNDING) wrong.push(`${g.id} ${side} ${all[side]}, Lichess ${accuracy}`);
        for (const [phase, want] of Object.entries(byPhase ?? {})) {
          const got = phaseAccuracy(input, (i) => phaseOf(i, d) === phase)[side];
          if (got === undefined || Math.abs(got - want) > ROUNDING) wrong.push(`${g.id} ${side} ${phase} ${got}, Lichess ${want}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});
