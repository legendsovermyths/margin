import type { EngineEval } from '../types';
import { drawnEval, terminalEval } from '../uci/terminal';
import type { UciSession } from '../uci/session';
import type { EvalPosition } from './requests';
import type { AnalyseJob } from './types';

/**
 * Every review engine runs with these options, on every device. With a fixed
 * node budget and a fresh hash per position, the hash size still changes the
 * search (and sometimes the best move), so it is fixed too.
 */
export const REVIEW_ENGINE_OPTIONS = { Threads: 1, Hash: 32, UCI_ShowWDL: 'true' } as const;

export interface JobHooks {
  cancelled(): boolean;
  onResult(index: number, ev: EngineEval, progress: { done: number; total: number; nps?: number }): void;
  /** Replace a worker that died; the position is retried once on the new one. */
  restart(slot: number): Promise<UciSession>;
}

/** The evaluation of a position where the game is over, which the engine is never asked about. */
export function settledEval(p: EvalPosition): EngineEval | undefined {
  return terminalEval(p.fen) ?? (p.drawn && drawnEval(p.drawn));
}

/**
 * Evaluate a job's positions across a pool of engines, one position per
 * engine at a time. Each search starts after `ucinewgame` with a fixed node
 * budget and REVIEW_ENGINE_OPTIONS, every evaluation is reproducible:
 * re-analysing a game gives the same grades on any machine, phone included.
 */
export async function runAnalyseJob(pool: UciSession[], job: AnalyseJob, meta: { engine: string; version: string }, hooks: JobHooks): Promise<void> {
  const total = job.positions.length;
  let next = 0;
  let done = 0;
  let lastNps: number | undefined;

  const search = async (worker: UciSession, p: EvalPosition): Promise<EngineEval> => {
    await worker.newGame();
    return worker.search(p.fen, job.limits, job.multipv, meta, (nps) => (lastNps = nps), p.position);
  };

  const work = async (slot: number) => {
    let worker = pool[slot]!;
    while (!hooks.cancelled()) {
      const index = next++;
      if (index >= total) return;
      const p = job.positions[index]!;
      let ev: EngineEval | undefined = settledEval(p);
      if (!ev) {
        try {
          ev = await search(worker, p);
        } catch (e) {
          if (hooks.cancelled()) return;
          worker.quit();
          worker = await hooks.restart(slot);
          pool[slot] = worker;
          console.warn('[engine] restarted a worker after', (e as Error).message);
          ev = await search(worker, p);
        }
      }
      if (hooks.cancelled()) return;
      done++;
      hooks.onResult(index, ev, { done, total, nps: lastNps ? lastNps * pool.length : undefined });
    }
  };

  await Promise.all(pool.map((_, slot) => work(slot)));
}
