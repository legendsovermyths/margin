import { describe, expect, it, vi } from 'vitest';
import type { Game } from '@shared/types';
import { PassRegistry } from './registry';
import { AbortError, runPipeline } from './runner';
import type { AnalysisPass, AnnotationStore, PassServices, StoredPassOutput } from './types';

const game = { id: 'g1' } as Game;
const services = { settings: { preset: 'fast' } } as unknown as PassServices;

function memoryStore(): AnnotationStore & { data: Map<string, StoredPassOutput> } {
  const data = new Map<string, StoredPassOutput>();
  return {
    data,
    load: async (g, p) => data.get(`${g}/${p}`),
    save: async (g, p, _v, stamp, d) => void data.set(`${g}/${p}`, { stamp, data: d }),
  };
}

function pass(id: string, requires: string[] = [], version = 1, fn?: (get: (id: string) => unknown) => unknown): AnalysisPass {
  return {
    id,
    label: id,
    version,
    requires,
    run: vi.fn(async (ctx) => (fn ? fn((x) => ctx.get(x)) : id)),
  };
}

describe('PassRegistry', () => {
  it('orders by dependencies', () => {
    const r = new PassRegistry().register(pass('c', ['b']), pass('a'), pass('b', ['a']));
    expect(r.order().map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(r.order(['b']).map((p) => p.id)).toEqual(['a', 'b']);
  });
  it('rejects cycles, unknown dependencies and duplicates', () => {
    expect(() => new PassRegistry().register(pass('a', ['b']), pass('b', ['a'])).order()).toThrow(/cycle/);
    expect(() => new PassRegistry().register(pass('a', ['zzz'])).order()).toThrow(/Unknown pass "zzz"/);
    expect(() => new PassRegistry().register(pass('a'), pass('a'))).toThrow(/Duplicate/);
  });
});

describe('runPipeline', () => {
  it('passes upstream outputs and caches results', async () => {
    const a = pass('a', [], 1, () => 2);
    const b = pass('b', ['a'], 1, (get) => (get('a') as number) * 10);
    const reg = new PassRegistry().register(a, b);
    const store = memoryStore();
    const r1 = await runPipeline(reg, store, game, [], services);
    expect(r1.outputs).toEqual({ a: 2, b: 20 });
    expect(r1.ran).toEqual(['a', 'b']);
    const r2 = await runPipeline(reg, store, game, [], services);
    expect(r2.cached).toEqual(['a', 'b']);
    expect(a.run).toHaveBeenCalledTimes(1);
  });
  it('re-runs a pass and its dependants when its version changes', async () => {
    const store = memoryStore();
    await runPipeline(new PassRegistry().register(pass('a'), pass('b', ['a']), pass('x')), store, game, [], services);
    const a2 = pass('a', [], 2);
    const b = pass('b', ['a']);
    const x = pass('x');
    const r = await runPipeline(new PassRegistry().register(a2, b, x), store, game, [], services);
    expect(r.ran).toEqual(['a', 'b']);
    expect(r.cached).toEqual(['x']);
  });
  it('respects cacheKey and force', async () => {
    const store = memoryStore();
    const e = { ...pass('engine'), cacheKey: (c: { services: PassServices }) => c.services.settings.preset };
    const reg = new PassRegistry().register(e);
    await runPipeline(reg, store, game, [], services);
    const deep = { settings: { preset: 'deep' } } as unknown as PassServices;
    expect((await runPipeline(reg, store, game, [], deep)).ran).toEqual(['engine']);
    expect((await runPipeline(reg, store, game, [], deep)).cached).toEqual(['engine']);
    expect((await runPipeline(reg, store, game, [], deep, { force: ['engine'] })).ran).toEqual(['engine']);
  });
  it('blocks reads of undeclared dependencies', async () => {
    const reg = new PassRegistry().register(pass('a'), pass('b', [], 1, (get) => get('a')));
    await expect(runPipeline(reg, memoryStore(), game, [], services)).rejects.toThrow(/without requiring/);
  });
  it('stops when aborted', async () => {
    const ctrl = new AbortController();
    const reg = new PassRegistry().register(pass('a', [], 1, () => ctrl.abort()), pass('b', ['a']));
    await expect(runPipeline(reg, memoryStore(), game, [], services, { signal: ctrl.signal })).rejects.toBeInstanceOf(AbortError);
  });
  it('reports overall progress', async () => {
    const seen: number[] = [];
    const reg = new PassRegistry().register(pass('a'), pass('b', ['a']));
    await runPipeline(reg, memoryStore(), game, [], services, { onProgress: (p) => seen.push(p.overall) });
    expect(seen[seen.length - 1]).toBe(1);
    expect(seen).toEqual([...seen].sort((x, y) => x - y));
  });
});
