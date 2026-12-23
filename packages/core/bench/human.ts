/**
 * Checks the human model against the original Maia-3 code: same legal moves,
 * same probabilities. Takes a JSON file of [{fen, self, opponent, p}], where p
 * holds what the original PyTorch model gives each legal move.
 *   npx vite-node packages/core/bench/human.ts original.json
 */
import { readFileSync } from 'node:fs';
import { humanMoves } from './humanNode';

interface Original {
  fen: string;
  self: number;
  opponent: number;
  p: Record<string, number>;
}

const best = (q: Record<string, number>) => Object.entries(q).sort((a, b) => b[1] - a[1])[0]![0];
const xs = JSON.parse(readFileSync(process.argv.find((a) => a.endsWith('.json'))!, 'utf8')) as Original[];
const ours = await humanMoves(xs);
let worst = 0;
let sum = 0;
let n = 0;
let top = 0;
let lists = 0;
xs.forEach((x, i) => {
  const p = ours[i]!;
  if (Object.keys(p).sort().join() !== Object.keys(x.p).sort().join()) {
    lists++;
    console.log('different moves', x.fen, Object.keys(p).sort().join(), Object.keys(x.p).sort().join());
  }
  if (best(p) !== best(x.p)) top++;
  for (const u in x.p) {
    const d = Math.abs((p[u] ?? 9) - x.p[u]!);
    worst = Math.max(worst, d);
    sum += d;
    n++;
  }
});
console.log(`${xs.length} positions: legal moves differ in ${lists}, most likely move in ${top}`);
console.log(`probability of a move: largest difference ${(100 * worst).toFixed(2)} points, mean ${((100 * sum) / n).toFixed(4)}`);
