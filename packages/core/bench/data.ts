import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { buildGame, parsePgnGames } from '../chess/pgn';
import type { EngineEval, Game, Ply } from '../types';
import { HERE } from './engine';

export interface BenchGame {
  id: string;
  /** Average Lichess rating band of the two players. */
  band: string;
  pgn: string;
  /** Set for the owner's own games: which side is theirs. */
  me?: 'w' | 'b';
}

export type GameSet = 'tuning' | 'heldout' | 'fresh' | 'mine';

const file = (name: string) => resolve(HERE, 'data', `${name}.json.gz`);

export function readData<T>(name: string): T {
  return JSON.parse(gunzipSync(readFileSync(file(name))).toString()) as T;
}

export const hasData = (name: string) => existsSync(file(name));

export function writeData(name: string, value: unknown): void {
  writeFileSync(file(name), gzipSync(JSON.stringify(value), { level: 9 }));
}

export function games(set: GameSet): BenchGame[] {
  if (set !== 'mine') return readData<BenchGame[]>(`games-${set}`);
  const raw = JSON.parse(readFileSync(resolve(HERE, '../fixtures/chesscom-recent-12.json'), 'utf8')) as { url: string; me: 'w' | 'b'; pgn: string }[];
  return raw.map((g) => ({ id: g.url.split('/').pop()!, band: 'mine', pgn: g.pgn, me: g.me }));
}

export function load(pgn: string): { game: Game; plies: Ply[]; fens: string[] } {
  const [parsed] = parsePgnGames(pgn);
  if (!parsed || parsed.error) throw new Error(parsed?.error ?? 'No game in the PGN');
  const { game, plies } = buildGame(parsed, { source: 'pgn', pgn });
  return { game, plies, fens: [game.initialFen, ...plies.map((p) => p.fenAfter)] };
}

/** One line of a reference search: centipawns or "#n" for White, and the start of the best line. */
export type RefEntry = [score: number | string, pv: string];

export const REFERENCE_NODES = 8_000_000;

export function packRef(e: EngineEval): RefEntry {
  const l = e.lines[0]!;
  return [l.mateWhite !== undefined ? `#${l.mateWhite}` : l.cpWhite!, l.pvUci.slice(0, 16).join(' ')];
}

export function unpackRef([score, pv]: RefEntry): EngineEval {
  const s = typeof score === 'string' ? { mateWhite: Number(score.slice(1)) } : { cpWhite: score };
  return { engine: 'stockfish', version: '19', limits: { nodes: REFERENCE_NODES }, multipv: 1, depth: 0, lines: [{ rank: 1, ...s, pvUci: pv ? pv.split(' ') : [] }] };
}
