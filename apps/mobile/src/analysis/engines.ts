import type { EngineEval, EngineLimits } from '@margin/core/types';
import { REVIEW_ENGINE_OPTIONS, runAnalyseJob } from '@margin/core/engine/jobs';
import type { PositionRequest } from '@margin/core/pipeline/types';
import { UciSession } from '@margin/core/uci/session';
import { satisfies } from '@margin/app/analysis/cache';
import { terminalEval } from '@margin/core/uci/terminal';
import { NativeTransport, engineSlot, reviewPoolSize } from '../engine/native';
import { getStore } from '../data/store';

let pool: Promise<UciSession[]> | null = null;
let poolMultipv = 0;

async function startEngine(instance: number, multipv: number): Promise<UciSession> {
  const s = new UciSession(new NativeTransport(instance));
  await s.start(20_000);
  await s.setOptions({ ...REVIEW_ENGINE_OPTIONS, MultiPV: multipv });
  return s;
}

/**
 * The review engines: single-threaded, with the same options as every desktop
 * worker, so a game graded on the phone gets exactly the desktop's evaluations.
 * Throughput comes from running several in parallel.
 */
async function reviewPool(multipv: number): Promise<UciSession[]> {
  if (pool && poolMultipv !== multipv) {
    const engines = await pool;
    await Promise.all(engines.map((e) => e.setOptions({ MultiPV: multipv })));
    poolMultipv = multipv;
  }
  if (!pool) {
    poolMultipv = multipv;
    pool = Promise.all(Array.from({ length: reviewPoolSize() }, (_, i) => startEngine(i, multipv))).catch((e) => {
      pool = null;
      throw e;
    });
  }
  return pool;
}

export async function engineVersion(): Promise<string> {
  return (await reviewPool(3))[0]!.id.version;
}

const usable = (e: EngineEval, o: { limits: EngineLimits; multipv: number; exact?: boolean }, version: string) =>
  satisfies(e, { ...o.limits, multipv: o.multipv, version }) && (!o.exact || !!e.terminal || (e.limits.nodes === o.limits.nodes && e.multipv === o.multipv));

const aborted = () => Object.assign(new Error('Analysis cancelled'), { name: 'AbortError' });

let jobs: Promise<unknown> = Promise.resolve();

/**
 * Evaluate positions, reusing cached evaluations that are at least as thorough
 * and caching new ones. `onEach` fires as results arrive, in any order. Calls
 * run one after another: the pool serves one job at a time.
 */
export function evaluatePositions(...args: Parameters<typeof evaluateNow>): Promise<EngineEval[]> {
  const run = jobs.then(() => evaluateNow(...args));
  jobs = run.catch(() => undefined);
  return run;
}

async function evaluateNow(
  positions: PositionRequest[],
  /** `exact`: only accept cached evaluations with this very budget, not deeper ones, so results can be compared. */
  opts: { limits: EngineLimits; multipv: number; exact?: boolean },
  onEach?: (index: number, ev: EngineEval, progress: { done: number; total: number; nps?: number }) => void,
  signal?: AbortSignal,
): Promise<EngineEval[]> {
  const store = await getStore();
  const engines = await reviewPool(opts.multipv);
  const version = engines[0]!.id.version;
  const out: (EngineEval | undefined)[] = new Array(positions.length);
  const cache = await store.cachedEvals([...new Set(positions.map((p) => p.fenKey))]);
  const missing = new Map<string, number[]>();
  positions.forEach((p, i) => {
    const hit = cache.get(p.fenKey)?.find((e) => usable(e, opts, version));
    if (hit) out[i] = hit;
    else missing.set(p.fenKey, [...(missing.get(p.fenKey) ?? []), i]);
  });
  let done = 0;
  const total = positions.length;
  out.forEach((ev, i) => ev && onEach?.(i, ev, { done: ++done, total }));
  if (!missing.size) return out as EngineEval[];

  let cancelled = signal?.aborted ?? false;
  const onAbort = () => {
    cancelled = true;
    engines.forEach((e) => e.stopSearch());
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  const jobPositions = [...missing.keys()].map((fenKey) => ({ fenKey, fen: positions[missing.get(fenKey)![0]!]!.fen }));
  try {
    await runAnalyseJob(engines, { jobId: 'review', positions: jobPositions, limits: opts.limits, multipv: opts.multipv }, { engine: 'stockfish', version }, {
      cancelled: () => cancelled,
      onResult: (i, ev, p) => {
        const { fenKey } = jobPositions[i]!;
        void store.storeEval(fenKey, ev);
        for (const idx of missing.get(fenKey) ?? []) {
          out[idx] = ev;
          onEach?.(idx, ev, { done: ++done, total, nps: p.nps });
        }
      },
      restart: (slot) => startEngine(slot, opts.multipv),
    });
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  if (cancelled) throw aborted();
  if (out.some((e) => !e)) throw new Error('The engine returned incomplete results');
  return out as EngineEval[];
}

let checker: Promise<UciSession> | null = null;
let checking: Promise<unknown> = Promise.resolve();

/**
 * Evaluate one position exactly as a review would (same engine options, node
 * budget and fresh hash), on its own engine so it never waits for a review.
 */
export function checkPosition(fen: string, fenKey: string, opts: { limits: EngineLimits; multipv: number; exact?: boolean }, signal?: AbortSignal): Promise<EngineEval> {
  const run = checking.then(async () => {
    if (signal?.aborted) throw aborted();
    const store = await getStore();
    checker ??= startEngine(engineSlot.check(), opts.multipv).catch((e) => {
      checker = null;
      throw e;
    });
    const engine = await checker;
    const version = engine.id.version;
    const cached = (await store.cachedEvals([fenKey])).get(fenKey)?.find((e) => usable(e, opts, version));
    if (cached) return cached;
    const terminal = terminalEval(fen);
    if (terminal) return terminal;
    await engine.setOptions({ MultiPV: opts.multipv });
    await engine.newGame();
    const stop = () => engine.stopSearch();
    signal?.addEventListener('abort', stop, { once: true });
    const ev = await engine.search(fen, opts.limits, opts.multipv, { engine: 'stockfish', version }).finally(() => signal?.removeEventListener('abort', stop));
    // A search cut short is shallower than it claims to be.
    if (signal?.aborted) throw aborted();
    await store.storeEval(fenKey, ev);
    return ev;
  });
  checking = run.catch(() => undefined);
  return run;
}
