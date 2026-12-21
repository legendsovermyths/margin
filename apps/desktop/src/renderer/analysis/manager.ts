import { create } from 'zustand';
import type { EngineEval, Settings } from '@margin/core/types';
import { ENGINE_PRESETS } from '@margin/core/types';
import { runPipeline } from '@margin/core/pipeline/runner';
import type { PassServices, RunProgress } from '@margin/core/pipeline/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import { ensureCoach } from '../features/coach/coach';
import { db } from '../db/schema';
import { annotationStore, loadGame } from '../db/repo';
import { evaluatePositions } from '../engine/nativeProvider';
import { probeTablebaseCached } from './tablebase';
import { passRegistry } from '../plugins/registry';

interface AnalysisState {
  queue: string[];
  currentId?: string;
  progress?: RunProgress;
  /** Evaluations streaming in for the game being analysed, by position index. */
  liveEvals: Record<number, EngineEval>;
  errors: Record<string, string>;
  enqueue(ids: string[], opts?: { front?: boolean }): void;
  cancel(id?: string): void;
}

let controller: AbortController | null = null;

export const useAnalysis = create<AnalysisState>((set, get) => ({
  queue: [],
  liveEvals: {},
  errors: {},
  enqueue(ids, opts) {
    const { queue, currentId } = get();
    const fresh = ids.filter((id) => id !== currentId);
    const rest = queue.filter((q) => !fresh.includes(q));
    set({ queue: opts?.front ? [...fresh, ...rest] : [...rest, ...fresh] });
    void pump();
  },
  cancel(id) {
    const { currentId, queue } = get();
    if (!id || id === currentId) controller?.abort();
    set({ queue: id ? queue.filter((q) => q !== id) : [] });
  },
}));

export function analysisSettings(s: Settings) {
  return {
    preset: s.enginePreset,
    limits: { nodes: ENGINE_PRESETS[s.enginePreset].nodes },
    multipv: 3,
    ratingAware: s.ratingAware ?? true,
  };
}

let pumping = false;

async function pump(): Promise<void> {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const [next, ...rest] = useAnalysis.getState().queue;
      if (!next) break;
      useAnalysis.setState({ queue: rest, currentId: next, progress: undefined, liveEvals: {} });
      try {
        await analyseGame(next);
        useAnalysis.setState((s) => {
          const errors = { ...s.errors };
          delete errors[next];
          return { errors };
        });
      } catch (e) {
        const err = e as Error;
        if (err.name !== 'AbortError') {
          console.error('[analysis]', err);
          useAnalysis.setState((s) => ({ errors: { ...s.errors, [next]: err.message } }));
        }
      } finally {
        useAnalysis.setState({ currentId: undefined, progress: undefined, liveEvals: {} });
      }
    }
  } finally {
    pumping = false;
  }
}

async function analyseGame(id: string): Promise<void> {
  const loaded = await loadGame(id);
  if (!loaded) throw new Error('Game not found');
  const [settings, status] = await Promise.all([window.margin.settings.get(), window.margin.engine.status()]);
  if (status.state !== 'ready') throw new Error('Stockfish is not configured');
  const as = analysisSettings(settings);
  controller = new AbortController();
  const signal = controller.signal;
  const services: PassServices = {
    settings: as,
    evaluate: (positions, onEach, sig, extra) =>
      evaluatePositions(
        positions,
        { limits: as.limits, multipv: as.multipv, version: status.version ?? 'unknown' },
        (i, ev) => {
          if (!extra) useAnalysis.setState((s) => ({ liveEvals: { ...s.liveEvals, [i]: ev } }));
          onEach?.(i, ev);
        },
        sig,
      ),
    probeTablebase: probeTablebaseCached,
  };
  const result = await runPipeline(passRegistry(), annotationStore, loaded.game, loaded.plies, services, {
    signal,
    onProgress: (p) => useAnalysis.setState({ progress: p }),
  });
  const summary = result.outputs.summary as GameSummary | undefined;
  await db.transaction('rw', db.games, db.gameSummary, async () => {
    if (summary) await db.gameSummary.put(summary);
    await db.games.update(id, { analysedAt: Date.now(), analysedWith: as.preset });
  });
  // The coach runs in the background and never holds up the analysis queue.
  void ensureCoach(id);
}
