import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { PuzzleBank } from '../../src/main/tactics/bank';
import { judgeMove, solverColor } from '@margin/core/trainer/puzzles';
import { addMove, createTree, nodeAt } from '@margin/core/analysis/tree';

const bank = new PuzzleBank(process.env.MARGIN_PUZZLES ?? resolve(__dirname, '../../resources/puzzles/puzzles.tsv.gz'));

describe('puzzle bank', () => {
  beforeAll(async () => {
    const t0 = Date.now();
    await bank.load();
    console.log(`loaded ${bank.count} puzzles in ${Date.now() - t0} ms`);
  }, 60_000);

  it('indexes the whole set with themes and ratings', () => {
    const info = bank.info();
    expect(info.count).toBeGreaterThanOrEqual(500_000);
    expect(info.themes.length).toBeGreaterThan(60);
    expect(info.themes.find((t) => t.id === 'fork')!.count).toBeGreaterThan(10_000);
    expect(info.minRating).toBeLessThan(500);
  });

  it('filters by theme and rating, excludes seen puzzles, and is fast', () => {
    const q = { themes: ['fork', 'pin'], minRating: 1400, maxRating: 1600 };
    const t0 = performance.now();
    const n = bank.countMatching(q);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(n).toBeGreaterThan(1000);
    const seen: string[] = [];
    for (let i = 0; i < 25; i++) {
      const p = bank.next({ ...q, exclude: seen })!;
      expect(p.rating).toBeGreaterThanOrEqual(1400);
      expect(p.rating).toBeLessThanOrEqual(1600);
      expect(p.themes.some((t) => t === 'fork' || t === 'pin')).toBe(true);
      expect(seen).not.toContain(p.id);
      seen.push(p.id);
    }
  });

  it('every sampled puzzle is playable with the solver logic', () => {
    for (let i = 0; i < 200; i++) {
      const p = bank.next({ themes: [], minRating: 0, maxRating: 4000 })!;
      const root = createTree(p.fen);
      let path = addMove(root, [], p.moves[0]!)!;
      expect(path, p.id).toBeTruthy();
      expect(solverColor(p)).toBe(nodeAt(root, path)!.fen.split(' ')[1] === 'w' ? 'white' : 'black');
      for (let s = 1; s < p.moves.length; s += 2) {
        const v = judgeMove(p, nodeAt(root, path)!.fen, s, p.moves[s]!);
        expect(v, `${p.id} step ${s}`).toBe(s >= p.moves.length - 1 ? 'complete' : 'correct');
        if (v === 'complete') break;
        path = addMove(root, path, p.moves[s]!)!;
        path = addMove(root, path, p.moves[s + 1]!)!;
      }
    }
  });
});
