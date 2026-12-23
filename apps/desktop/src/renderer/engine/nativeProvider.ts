import type { EngineEval, EngineLimits } from '@margin/core/types';
import type { PositionRequest } from '@margin/core/pipeline/types';
import { cachedEvals, satisfies, storeEval } from '../db/repo';

let seq = 0;

export class EngineError extends Error {}

/**
 * Evaluates positions with the native engine in the main process, reading and
 * writing the shared position cache so repeated positions are free.
 */
export async function evaluatePositions(
  positions: PositionRequest[],
  opts: {
    limits: EngineLimits;
    multipv: number;
    version: string;
    /** Only accept cached evaluations with this very budget, not deeper ones, so results can be compared. */
    exact?: boolean;
    /** Run now, beside any review in progress. */
    quick?: boolean;
  },
  onEach?: (index: number, ev: EngineEval) => void,
  signal?: AbortSignal,
): Promise<EngineEval[]> {
  const out: (EngineEval | undefined)[] = new Array(positions.length);
  const cache = await cachedEvals([...new Set(positions.map((p) => p.fenKey))]);
  const missing: { index: number; req: PositionRequest }[] = [];
  positions.forEach((p, index) => {
    const hit = cache.get(p.fenKey)?.find((e) => satisfies(e, { ...opts.limits, multipv: opts.multipv, version: opts.version }) && (!opts.exact || !!e.terminal || (e.limits.nodes === opts.limits.nodes && e.multipv === opts.multipv)));
    if (hit) out[index] = hit;
    else missing.push({ index, req: p });
  });
  out.forEach((ev, i) => ev && onEach?.(i, ev));
  if (!missing.length) return out as EngineEval[];

  // Deduplicate repeated positions within the game.
  const unique = new Map<string, number[]>();
  for (const m of missing) unique.set(m.req.fenKey, [...(unique.get(m.req.fenKey) ?? []), m.index]);
  const jobPositions = [...unique.keys()].map((fenKey) => ({ fenKey, fen: positions[unique.get(fenKey)![0]!]!.fen }));

  const jobId = `job-${Date.now()}-${++seq}`;
  const api = window.margin.engine;
  await new Promise<void>((resolve, reject) => {
    const offs: (() => void)[] = [];
    const cleanup = () => offs.forEach((f) => f());
    const onAbort = () => void api.cancel(jobId);
    signal?.addEventListener('abort', onAbort, { once: true });
    offs.push(() => signal?.removeEventListener('abort', onAbort));
    offs.push(
      api.onResult((e) => {
        if (e.jobId !== jobId) return;
        void storeEval(e.fenKey, e.eval);
        for (const idx of unique.get(e.fenKey) ?? []) {
          out[idx] = e.eval;
          onEach?.(idx, e.eval);
        }
      }),
    );
    offs.push(
      api.onJobDone((e) => {
        if (e.jobId !== jobId) return;
        cleanup();
        if (e.status === 'done') resolve();
        else if (e.status === 'cancelled') reject(new DOMException('Analysis cancelled', 'AbortError'));
        else reject(new EngineError(e.message ?? 'Engine error'));
      }),
    );
    api.analyse({ jobId, positions: jobPositions, limits: opts.limits, multipv: opts.multipv, ...(opts.quick ? { quick: true } : {}) }).catch((err: Error) => {
      cleanup();
      reject(err);
    });
  });
  if (out.some((e) => !e)) throw new EngineError('Engine returned incomplete results');
  return out as EngineEval[];
}
