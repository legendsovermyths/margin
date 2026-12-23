import { useMemo } from 'react';
import { explainBudget, type ExplainEngine } from '@margin/app/analysis/explain';
import type { EnginePreset } from '@margin/core/types';
import { checkPosition, evaluatePositions } from '../../analysis/engines';
import { probeTablebaseCached, useAnalysis } from '../../analysis/manager';
import { useSettings } from '../../data/settings';

/** The review engines, for explanations; undefined while the board isn't in front. */
export function useExplainEngine(awake: boolean): ExplainEngine | undefined {
  const preset = (useSettings((s) => s.values.enginePreset) as EnginePreset | undefined) ?? 'fast';
  return useMemo(
    () =>
      awake
        ? {
            budget: explainBudget(preset),
            // The engine is built into the app, so there is only ever one.
            version: 'app',
            async evaluate(positions, opts, signal) {
              if (!useAnalysis.getState().currentId) return evaluatePositions(positions, opts, undefined, signal);
              // The review engines serve one job at a time; while a game is under review, use the spare one.
              const out = [];
              for (const p of positions) out.push(await checkPosition(p.fen, p.fenKey, opts, signal));
              return out;
            },
            probeTablebase: probeTablebaseCached,
          }
        : undefined,
    [awake, preset],
  );
}
