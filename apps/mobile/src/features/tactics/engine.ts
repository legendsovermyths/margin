import type { EngineEval } from '@margin/core/types';
import { ENGINE_PRESETS } from '@margin/core/types';
import { evalPosition } from '@margin/core/engine/requests';
import { REVIEW_ENGINE_OPTIONS, runAnalyseJob } from '@margin/core/engine/jobs';
import { UciSession } from '@margin/core/uci/session';
import { satisfies } from '@margin/app/analysis/cache';
import { NativeTransport, engineSlot } from '../../engine/native';
import { getStore } from '../../data/store';

/** Node budget for tactics searches: the Fast preset, as on the desktop. */
export const TACTICS_NODES = ENGINE_PRESETS.fast.nodes;

let engine: Promise<UciSession> | null = null;
let multipvSet = 0;
/** Searches run one after another on the tactics engine. */
let queue: Promise<unknown> = Promise.resolve();
/** Bumped when the engine is quit, which cancels the searches running on it. */
let generation = 0;

async function start(): Promise<UciSession> {
  let s = new UciSession(new NativeTransport(engineSlot.tactics()));
  // A quit engine is released once it has stopped, which can take a moment.
  for (let tries = 0; ; tries++) {
    try {
      await s.start(20_000);
      break;
    } catch (e) {
      if (tries >= 20 || !/already in use/.test((e as Error).message)) throw e;
      await new Promise((r) => setTimeout(r, 150));
      s = new UciSession(new NativeTransport(engineSlot.tactics()));
    }
  }
  // The review options, so evaluations are shared with the review cache.
  await s.setOptions({ ...REVIEW_ENGINE_OPTIONS, MultiPV: 1 });
  multipvSet = 1;
  return s;
}

function session(): Promise<UciSession> {
  engine ??= start().catch((e) => {
    engine = null;
    throw e;
  });
  return engine;
}

export async function tacticsEngineVersion(): Promise<string> {
  return (await session()).id.version;
}

/** Quit the tactics engine (when the screen is left); the next search starts it again. */
export function quitTacticsEngine(): void {
  const e = engine;
  engine = null;
  generation++;
  void e?.then((s) => s.quit()).catch(() => {});
}

/**
 * Evaluate positions on the tactics engine with the Fast budget, reusing
 * cached evaluations that are at least as thorough and caching new ones.
 */
export function evaluate(fens: string[], multipv: number, signal?: AbortSignal): Promise<EngineEval[]> {
  const run = queue.then(() => evaluateNow(fens, multipv, signal));
  queue = run.catch(() => {});
  return run;
}

async function evaluateNow(fens: string[], multipv: number, signal?: AbortSignal): Promise<EngineEval[]> {
  if (signal?.aborted) throw abortError();
  const store = await getStore();
  const gen = generation;
  const s = await session();
  const version = s.id.version;
  const limits = { nodes: TACTICS_NODES };
  const positions = fens.map(evalPosition);
  const keys = positions.map((p) => p.fenKey);
  const out: (EngineEval | undefined)[] = new Array(fens.length);
  const cache = await store.cachedEvals([...new Set(keys)]);
  const missing: number[] = [];
  keys.forEach((k, i) => {
    const hit = cache.get(k)?.find((e) => satisfies(e, { ...limits, multipv, version }));
    if (hit) out[i] = hit;
    else missing.push(i);
  });
  if (!missing.length) return out as EngineEval[];

  if (multipvSet !== multipv) {
    await s.setOptions({ MultiPV: multipv });
    multipvSet = multipv;
  }
  let cancelled = false;
  const onAbort = () => {
    cancelled = true;
    s.stopSearch();
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  const pool = [s];
  try {
    await runAnalyseJob(
      pool,
      { jobId: 'tactics', positions: missing.map((i) => positions[i]!), limits, multipv },
      { engine: 'stockfish', version },
      {
        cancelled: () => cancelled || gen !== generation,
        onResult: (j, ev) => {
          const i = missing[j]!;
          out[i] = ev;
          void store.storeEval(keys[i]!, ev);
        },
        restart: async () => {
          engine = null;
          const fresh = await session();
          multipvSet = 1;
          await fresh.setOptions({ MultiPV: multipv });
          multipvSet = multipv;
          return fresh;
        },
      },
    );
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  if (cancelled || gen !== generation) throw abortError();
  if (out.some((e) => !e)) throw new Error('The engine returned incomplete results');
  return out as EngineEval[];
}

function abortError(): Error {
  return Object.assign(new Error('Cancelled'), { name: 'AbortError' });
}
