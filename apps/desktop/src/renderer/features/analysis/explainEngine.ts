import { useMemo } from 'react';
import { explainBudget, type ExplainEngine } from '@margin/app/analysis/explain';
import { probeTablebaseCached } from '../../analysis/tablebase';
import { evaluatePositions } from '../../engine/nativeProvider';
import { useApp } from '../../lib/appState';

/** The review engines, for explanations; undefined while Stockfish isn't ready. */
export function useExplainEngine(): ExplainEngine | undefined {
  const preset = useApp((s) => s.settings?.enginePreset);
  const version = useApp((s) => (s.engine?.state === 'ready' ? s.engine.version : undefined));
  return useMemo(
    () =>
      preset && version !== undefined
        ? {
            budget: explainBudget(preset),
            version,
            evaluate: (positions, opts, signal) => evaluatePositions(positions, { ...opts, version }, undefined, signal),
            probeTablebase: probeTablebaseCached,
          }
        : undefined,
    [preset, version],
  );
}
