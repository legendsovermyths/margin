import { useEffect, useMemo, useState } from 'react';
import { ENGINE_PRESETS, type EngineEval, type EngineLimits, type EnginePreset, type TablebaseResult } from '@margin/core/types';
import { fenKey } from '@margin/core/chess/position';
import type { PositionRequest } from '@margin/core/pipeline/types';
import { compareMoves, type Comparison } from '@margin/core/explain/compare';
import { explainMove, type EarlierMove, type MoveExplanation } from '@margin/core/explain/explainMove';
import type { CompareSet } from './board';

export interface ExplainBudget {
  limits: EngineLimits & { nodes: number };
  multipv: number;
}

/** The engine as explanations use it. Keep one object while nothing about it changes. */
export interface ExplainEngine {
  budget: ExplainBudget;
  version: string;
  /** `exact`: don't accept cached evaluations with a bigger budget, so results can be compared. */
  evaluate(positions: PositionRequest[], opts: ExplainBudget & { exact: boolean }, signal: AbortSignal): Promise<EngineEval[]>;
  probeTablebase(fen: string): Promise<TablebaseResult | null>;
}

/** The review's budget, but someone is waiting: the Deep setting stops at Balanced. */
export function explainBudget(preset: EnginePreset): ExplainBudget {
  return { limits: { nodes: Math.min(ENGINE_PRESETS[preset].nodes, ENGINE_PRESETS.balanced.nodes) }, multipv: 3 };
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

const request = (fen: string): PositionRequest => ({ fen, fenKey: fenKey(fen) });

/** Explain how the position `fen` came about, and evaluate it. A late answer for another position is dropped. */
export function useExplanation(fen: string, subject: Subject | undefined, engine: ExplainEngine | undefined): Explanation {
  const [state, setState] = useState<{ key: string; engine: ExplainEngine; value: Explanation }>();
  const key = [fen, subject?.fen, subject?.uci, ...(subject?.earlier ?? []).map((m) => m.uci)].join('|');

  useEffect(() => {
    if (!engine) return;
    const ctrl = new AbortController();
    const done = (value: Explanation) => !ctrl.signal.aborted && setState({ key, engine, value });
    const evaluate = (fens: string[]) => engine.evaluate(fens.map(request), { ...engine.budget, exact: false }, ctrl.signal);
    // Stepping quickly through moves shouldn't start a search for each.
    const t = setTimeout(() => {
      const run = async (): Promise<Explanation> => {
        if (!subject) return { status: 'ready', position: (await evaluate([fen]))[0]! };
        const move = await explainMove(subject, { evaluate, probeTablebase: engine.probeTablebase });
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
  }, [engine, key]);

  if (!engine) return { status: 'off' };
  return state?.key === key && state.engine === engine ? state.value : { status: 'working' };
}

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
export function useComparison(set: CompareSet | undefined, engine: ExplainEngine | undefined): ComparisonState {
  const key = set && engine ? [set.fen, ...set.earlier.map((m) => m.uci), engine.budget.limits.nodes, engine.version].join('|') : '';
  const [state, setState] = useState<{ key: string; results: Record<string, MoveExplanation>; failed: boolean }>({ key: '', results: NONE, failed: false });
  const results = state.key === key ? state.results : NONE;
  const moves = set?.moves.join(' ') ?? '';

  useEffect(() => {
    if (!set || !engine) return;
    const missing = set.moves.filter((m) => !results[m]);
    if (!missing.length) return;
    const ctrl = new AbortController();
    // The moves share positions; each is searched once.
    const asked = new Map<string, Promise<EngineEval>>();
    const evaluate = (fens: string[]): Promise<EngineEval[]> => {
      const fresh = [...new Map(fens.map((fen) => [fenKey(fen), fen])).values()].filter((fen) => !asked.has(fenKey(fen)));
      if (fresh.length) {
        const job = engine.evaluate(fresh.map(request), { ...engine.budget, exact: true }, ctrl.signal);
        fresh.forEach((fen, i) => asked.set(fenKey(fen), job.then((r) => r[i]!)));
      }
      return Promise.all(fens.map((fen) => asked.get(fenKey(fen))!));
    };
    const put = (patch: Record<string, MoveExplanation>, failed: boolean) =>
      !ctrl.signal.aborted && setState((s) => ({ key, results: { ...(s.key === key ? s.results : NONE), ...patch }, failed }));
    for (const uci of missing) {
      explainMove({ fen: set.fen, uci, earlier: set.earlier }, { evaluate, probeTablebase: engine.probeTablebase }).then(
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
  }, [key, moves, engine]);

  const comparison = useMemo(() => {
    const all = moves.split(' ').map((m) => results[m]);
    return all.length > 1 && all.every((r) => r !== undefined) ? compareMoves(all) : undefined;
  }, [moves, results]);

  return { results, failed: state.key === key && state.failed, comparison, nodes: engine?.budget.limits.nodes };
}
