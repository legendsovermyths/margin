/**
 * Builds the deep reference for a set of games: every position searched on
 * its own at 8M nodes. Takes hours; the result is committed under data/.
 *   npx vite-node packages/core/bench/reference.ts heldout
 */
import { terminalEval } from '../uci/terminal';
import { games, load, packRef, REFERENCE_NODES, writeData, type GameSet, type RefEntry } from './data';
import { resolve } from 'node:path';
import { BenchEngine, fenSearch, HERE } from './engine';

const set = (process.argv[2] ?? 'heldout') as GameSet;
const fens = [...new Set(games(set).flatMap((g) => load(g.pgn).fens))].filter((f) => !terminalEval(f));
const engine = new BenchEngine(resolve(HERE, '.cache/reference.jsonl'));
const evals = await engine.run(fens.map((f) => fenSearch(f, REFERENCE_NODES, 1)), `reference ${set}`);
const out: Record<string, RefEntry> = {};
fens.forEach((f, i) => (out[f] = packRef(evals[i]!)));
writeData(`reference-${set}`, out);
console.log(`reference-${set}: ${fens.length} positions`);
engine.quit();
