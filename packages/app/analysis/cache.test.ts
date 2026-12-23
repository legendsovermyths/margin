import { expect, it } from 'vitest';
import type { EngineEval } from '@margin/core/types';
import { satisfies } from './cache';

it('reuses a deeper evaluation, except in a review, which needs exactly its own', () => {
  const ev = { engine: 'stockfish', version: '19', limits: { nodes: 3000 }, multipv: 3, depth: 20, lines: [] } as EngineEval;
  const want = { nodes: 1000, multipv: 3, version: '19' };
  expect(satisfies(ev, want)).toBe(true);
  expect(satisfies(ev, { ...want, exact: true })).toBe(false);
  expect(satisfies(ev, { ...want, nodes: 3000, exact: true })).toBe(true);
  expect(satisfies({ ...ev, terminal: 'checkmate' }, { ...want, exact: true })).toBe(true);
});
