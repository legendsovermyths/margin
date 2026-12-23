import { create } from 'zustand';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { ENGINE_PRESETS, type EngineEval, type EnginePreset, type TablebaseResult } from '@margin/core/types';
import { corePasses, type GameSummary } from '@margin/core/pipeline/passes';
import { PassRegistry } from '@margin/core/pipeline/registry';
import { runPipeline } from '@margin/core/pipeline/runner';
import type { AnalysisSettings, PassServices, RunProgress } from '@margin/core/pipeline/types';
import { evalKey } from '@margin/core/engine/requests';
import { probeTablebase } from '@margin/core/net/tablebase';
import { getStore } from '../data/store';
import { useSettings } from '../data/settings';
import { readLevel, type Level } from '@margin/core/level/rating';
import { evaluatePositions } from './engines';
import { humanMoves } from './human';

interface AnalysisState {
  queue: string[];
  currentId?: string;
  progress?: RunProgress;
  /** Positions evaluated so far for the game being analysed, and the node rate. */
  evals: { done: number; total: number; nps?: number };
  /** Evaluations streaming in for the game being analysed, by position index. */
  liveEvals: Record<number, EngineEval>;
  /** Moves of the game being analysed whose grade is still being checked, by ply. */
  checking: ReadonlySet<number>;
  errors: Record<string, string>;
  enqueue(ids: string[], opts?: { front?: boolean }): void;
  cancel(id?: string): void;
}

const NONE: ReadonlySet<number> = new Set();

let controller: AbortController | null = null;

export const useAnalysis = create<AnalysisState>((set, get) => ({
  queue: [],
  evals: { done: 0, total: 0 },
  liveEvals: {},
  checking: NONE,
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

export function analysisSettings(preset: EnginePreset, level: Level): AnalysisSettings {
  return { preset, quick: { nodes: ENGINE_PRESETS[preset].quick }, limits: { nodes: ENGINE_PRESETS[preset].nodes }, duel: { nodes: ENGINE_PRESETS[preset].duel }, multipv: 3, level };
}

const registry = new PassRegistry().register(...corePasses);

/** Tablebase probe with a persistent cache; failures are not cached, so they can be retried. */
export async function probeTablebaseCached(fen: string): Promise<TablebaseResult | null> {
  const store = await getStore();
  const key = evalKey(fen);
  const row = await store.getTablebase(key);
  if (row) return row.result;
  const result = await probeTablebase(fen);
  if (result) await store.putTablebase({ fenKey: key, result, fetchedAt: Date.now() });
  return result;
}

let pumping = false;

async function pump(): Promise<void> {
  if (pumping) return;
  pumping = true;
  // Keep the screen on while games are analysed; iOS suspends the engines in the background.
  await activateKeepAwakeAsync('analysis').catch(() => undefined);
  try {
    for (;;) {
      const [next, ...rest] = useAnalysis.getState().queue;
      if (!next) break;
      useAnalysis.setState({ queue: rest, currentId: next, progress: undefined, liveEvals: {}, checking: NONE, evals: { done: 0, total: 0 } });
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
          console.warn('[analysis]', err.message);
          useAnalysis.setState((s) => ({ errors: { ...s.errors, [next]: err.message } }));
        }
      } finally {
        useAnalysis.setState({ currentId: undefined, progress: undefined, liveEvals: {}, checking: NONE });
      }
    }
  } finally {
    pumping = false;
    void deactivateKeepAwake('analysis');
  }
}

async function analyseGame(id: string): Promise<void> {
  const store = await getStore();
  const game = await store.getGame(id);
  if (!game) throw new Error('Game not found');
  const plies = await store.plies(id);
  const { values } = useSettings.getState();
  const as = analysisSettings((values.enginePreset as EnginePreset) ?? 'fast', readLevel(values.level));
  controller = new AbortController();
  const services: PassServices = {
    settings: as,
    probeTablebase: probeTablebaseCached,
    humanMoves,
    onChecking: (plies) => useAnalysis.setState({ checking: new Set(plies) }),
    evaluate: (positions, onEach, signal, o) =>
      evaluatePositions(
        positions,
        { limits: o?.limits ?? as.limits, multipv: as.multipv, exact: true },
        (i, ev, p) => {
          if (!o?.extra) useAnalysis.setState((s) => ({ liveEvals: { ...s.liveEvals, [o?.at?.[i] ?? i]: ev }, evals: p }));
          onEach?.(i, ev);
        },
        signal,
      ),
  };
  const result = await runPipeline(registry, store.annotationStore, game, plies, services, {
    signal: controller.signal,
    onProgress: (p) => useAnalysis.setState({ progress: p }),
    onPassDone: (id) => {
      if (id === 'classify') useAnalysis.setState({ checking: NONE });
    },
  });
  await store.markAnalysed(id, result.outputs.summary as GameSummary | undefined, as.preset);
}
