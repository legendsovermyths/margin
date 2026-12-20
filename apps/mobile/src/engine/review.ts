import type { EngineEval, Game, Ply } from '@margin/core/types';
import { REVIEW_ENGINE_OPTIONS, runAnalyseJob } from '@margin/core/engine/jobs';
import { corePasses } from '@margin/core/pipeline/passes';
import { PassRegistry } from '@margin/core/pipeline/registry';
import { runPipeline, type RunResult } from '@margin/core/pipeline/runner';
import type { AnalysisSettings, AnnotationStore, PassServices } from '@margin/core/pipeline/types';
import { probeTablebase } from '@margin/core/net/tablebase';
import { UciSession } from '@margin/core/uci/session';
import { NativeTransport, reviewPoolSize } from './native';

let pool: Promise<UciSession[]> | null = null;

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
function reviewPool(multipv: number): Promise<UciSession[]> {
  pool ??= Promise.all(Array.from({ length: reviewPoolSize() }, (_, i) => startEngine(i, multipv))).catch((e) => {
    pool = null;
    throw e;
  });
  return pool;
}

export function memoryStore(): AnnotationStore {
  const rows = new Map<string, { stamp: string; data: unknown }>();
  return {
    load: async (gameId, passId) => rows.get(`${gameId}|${passId}`),
    save: async (gameId, passId, _v, stamp, data) => void rows.set(`${gameId}|${passId}`, { stamp, data }),
  };
}

/** Review a game end to end with the core passes. */
export async function reviewGame(
  game: Game,
  plies: Ply[],
  settings: AnalysisSettings,
  opts: { store?: AnnotationStore; onEval?: (done: number, total: number, nps?: number) => void; signal?: AbortSignal } = {},
): Promise<RunResult> {
  const engines = await reviewPool(settings.multipv);
  const services: PassServices = {
    settings,
    probeTablebase,
    evaluate: async (positions, onEach, signal) => {
      const out: EngineEval[] = new Array(positions.length);
      let cancelled = false;
      signal?.addEventListener('abort', () => {
        cancelled = true;
        engines.forEach((e) => e.stopSearch());
      });
      await runAnalyseJob(engines, { jobId: 'review', positions, limits: settings.limits, multipv: settings.multipv }, { engine: 'stockfish', version: engines[0]!.id.version }, {
        cancelled: () => cancelled,
        onResult: (i, ev, p) => {
          out[i] = ev;
          onEach?.(i, ev);
          opts.onEval?.(p.done, p.total, p.nps);
        },
        restart: (slot) => startEngine(slot, settings.multipv),
      });
      if (cancelled) throw new DOMException('Analysis cancelled', 'AbortError');
      return out;
    },
  };
  const registry = new PassRegistry().register(...corePasses);
  return runPipeline(registry, opts.store ?? memoryStore(), game, plies, services, { signal: opts.signal });
}
