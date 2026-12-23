import { useEffect, useState } from 'react';
import { ENGINE_PRESETS, type EngineEval, type EngineLimits, type Settings } from '@margin/core/types';
import { fenKey } from '@margin/core/chess/position';
import { explainMove, type EarlierMove, type MoveExplanation } from '@margin/core/explain/explainMove';
import { analysisSettings } from '../../analysis/manager';
import { probeTablebaseCached } from '../../analysis/tablebase';
import { evaluatePositions } from '../../engine/nativeProvider';
import { useApp } from '../../lib/appState';

/** Explanations are asked for while someone waits, so the Deep setting stops here. */
const MAX_NODES = ENGINE_PRESETS.balanced.nodes;

export function explainBudget(settings: Settings): { limits: EngineLimits & { nodes: number }; multipv: number } {
  const { limits, multipv } = analysisSettings(settings);
  return { limits: { ...limits, nodes: Math.min(limits.nodes ?? MAX_NODES, MAX_NODES) }, multipv };
}

/** The move to explain: the one that led to the position on the board. */
export interface Subject {
  fen: string;
  uci: string;
  earlier: EarlierMove[];
}

export type Explanation =
  | { status: 'off' | 'working' | 'failed' }
  /** `move` is missing at the start of a board, where no move has been played yet. */
  | { status: 'ready'; move?: MoveExplanation; position: EngineEval };

/** Explain how the position `fen` came about, and evaluate it. A late answer for another position is dropped. */
export function useExplanation(fen: string, subject: Subject | undefined, enabled: boolean): Explanation {
  const settings = useApp((s) => s.settings);
  const version = useApp((s) => (s.engine?.state === 'ready' ? s.engine.version : undefined));
  const [state, setState] = useState<{ key: string; value: Explanation }>();
  const on = enabled && !!settings && version !== undefined;
  const key = on ? [fen, subject?.fen, subject?.uci, ...(subject?.earlier ?? []).map((m) => m.uci)].join('|') : '';

  useEffect(() => {
    if (!on || !settings) return;
    const ctrl = new AbortController();
    const done = (value: Explanation) => !ctrl.signal.aborted && setState({ key, value });
    const { limits, multipv } = explainBudget(settings);
    const evaluate = (fens: string[]) => evaluatePositions(fens.map((f) => ({ fen: f, fenKey: fenKey(f) })), { limits, multipv, version }, undefined, ctrl.signal);
    // Stepping quickly through moves shouldn't start a search for each.
    const t = setTimeout(() => {
      const run = async (): Promise<Explanation> => {
        if (!subject) return { status: 'ready', position: (await evaluate([fen]))[0]! };
        const move = await explainMove(subject, { evaluate, probeTablebase: probeTablebaseCached });
        return move ? { status: 'ready', move, position: move.after } : { status: 'failed' };
      };
      run().then(done, (e: Error) => {
        if (e.name === 'AbortError') return;
        console.error('[analysis] explanation:', e);
        done({ status: 'failed' });
      });
    }, 120);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // `key` stands for the position and the moves before it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key, settings, version]);

  if (!on) return { status: 'off' };
  return state?.key === key ? state.value : { status: 'working' };
}
