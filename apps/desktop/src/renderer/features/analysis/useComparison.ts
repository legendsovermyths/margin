import { useEffect, useMemo, useState } from 'react';
import type { EngineEval } from '@margin/core/types';
import { fenKey } from '@margin/core/chess/position';
import { compareMoves, type Comparison } from '@margin/core/explain/compare';
import { explainMove, type MoveExplanation } from '@margin/core/explain/explainMove';
import { probeTablebaseCached } from '../../analysis/tablebase';
import { evaluatePositions } from '../../engine/nativeProvider';
import { useApp } from '../../lib/appState';
import type { CompareSet } from './store';
import { explainBudget } from './useExplanation';

export interface ComparisonState {
  /** Explanations by move, as they come in. */
  results: Record<string, MoveExplanation>;
  failed: boolean;
  /** Once every move is in. */
  comparison?: Comparison;
  /** Positions looked at per search, the same for every move. */
  nodes?: number;
}

const NONE: Record<string, MoveExplanation> = {};

/** Explain each compared move with one and the same search budget. */
export function useComparison(set: CompareSet | undefined): ComparisonState {
  const settings = useApp((s) => s.settings);
  const version = useApp((s) => (s.engine?.state === 'ready' ? s.engine.version : undefined));
  const budget = useMemo(() => settings && explainBudget(settings), [settings]);
  const key = set && budget ? [set.fen, ...set.earlier.map((m) => m.uci), budget.limits.nodes, budget.multipv, version].join('|') : '';
  const [state, setState] = useState<{ key: string; results: Record<string, MoveExplanation>; failed: boolean }>({ key: '', results: NONE, failed: false });
  const results = state.key === key ? state.results : NONE;
  const moves = set?.moves.join(' ') ?? '';

  useEffect(() => {
    if (!set || !budget || version === undefined) return;
    const missing = set.moves.filter((m) => !results[m]);
    if (!missing.length) return;
    const ctrl = new AbortController();
    // The moves share positions; each is searched once.
    const asked = new Map<string, Promise<EngineEval>>();
    const evaluate = (fens: string[]): Promise<EngineEval[]> => {
      const fresh = [...new Map(fens.map((fen) => [fenKey(fen), fen])).entries()].filter(([k]) => !asked.has(k));
      if (fresh.length) {
        const job = evaluatePositions(fresh.map(([k, fen]) => ({ fen, fenKey: k })), { ...budget, version, exact: true }, undefined, ctrl.signal);
        fresh.forEach(([k], i) => asked.set(k, job.then((r) => r[i]!)));
      }
      return Promise.all(fens.map((fen) => asked.get(fenKey(fen))!));
    };
    const put = (patch: Record<string, MoveExplanation>, failed: boolean) =>
      !ctrl.signal.aborted && setState((s) => ({ key, results: { ...(s.key === key ? s.results : NONE), ...patch }, failed }));
    for (const uci of missing) {
      explainMove({ fen: set.fen, uci, earlier: set.earlier }, { evaluate, probeTablebase: probeTablebaseCached }).then(
        (r) => put(r ? { [uci]: r } : {}, !r),
        (e: Error) => {
          if (e.name === 'AbortError') return;
          console.error('[analysis] comparison:', e);
          put({}, true);
        },
      );
    }
    return () => ctrl.abort();
    // `key` and `moves` stand for the set; results arriving must not restart the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, moves, version]);

  const comparison = useMemo(() => {
    const all = moves.split(' ').map((m) => results[m]);
    return all.length > 1 && all.every((r) => r !== undefined) ? compareMoves(all) : undefined;
  }, [moves, results]);

  return { results, failed: state.key === key && state.failed, comparison, nodes: budget?.limits.nodes };
}
