import { useEffect, useMemo, useRef } from 'react';
import type { EngineEval, Game, Ply } from '@margin/core/types';
import type {
  AccuracyOutput,
  ClassifyOutput,
  EngineOutput,
  ExplainOutput,
  KeyMomentsOutput,
  MaterialOutput,
  OpeningOutput,
  PhaseOutput,
  TablebaseOutput,
  TacticsOutput,
  TimeOutput,
} from '@margin/core/pipeline/passes';
import { evalWinWhite } from '@margin/core/maths/winprob';
import { useStoreQuery } from '../../data/hooks';
import { corePasses } from '@margin/core/pipeline/passes';
import type { EnginePreset } from '@margin/core/types';
import { outdatedPasses, shouldRefresh } from '@margin/app/analysis/outdated';
import { useAnalysis } from '../../analysis/manager';
import { useSettings } from '../../data/settings';

export interface ReviewData {
  game: Game;
  plies: Ply[];
  /** Evaluations for positions 0..N; entries may be missing while analysis streams in. */
  evals: (EngineEval | undefined)[];
  /** White win% per position, undefined where not yet evaluated. */
  winsWhite: (number | undefined)[];
  opening?: OpeningOutput;
  phase?: PhaseOutput;
  material?: MaterialOutput;
  tablebase?: TablebaseOutput;
  classify?: ClassifyOutput;
  accuracy?: AccuracyOutput;
  tactics?: TacticsOutput;
  time?: TimeOutput;
  keyMoments?: KeyMomentsOutput;
  explain?: ExplainOutput;
  analysing: boolean;
  complete: boolean;
  /** Passes a newer version of Margin computes differently than when this game was reviewed. */
  outdated: string[];
}

/** The game, its plies and every stored pass output, with engine results streaming in while it is analysed. */
export function useReviewData(gameId: string): ReviewData | null | undefined {
  const base = useStoreQuery(
    async (s) => {
      const game = await s.getGame(gameId);
      if (!game) return null;
      const plies = await s.plies(gameId);
      return { game, plies };
    },
    [gameId],
    ['games', 'plies'],
  );
  const rows = useStoreQuery((s) => s.annotations(gameId), [gameId], ['annotations']);
  const annotations = useMemo(() => (rows ? (Object.fromEntries(rows.map((r) => [r.passId, r.data])) as Record<string, unknown>) : undefined), [rows]);
  const outdated = useMemo(() => outdatedPasses(corePasses, rows ?? []), [rows]);
  const analysing = useAnalysis((s) => s.currentId === gameId);
  const liveEvals = useAnalysis((s) => (s.currentId === gameId ? s.liveEvals : undefined));

  return useMemo(() => {
    if (base === undefined) return undefined;
    if (base === null) return null;
    const a = annotations ?? {};
    const n = base.plies.length + 1;
    const engine = a.engine as EngineOutput | undefined;
    // While the engine pass runs, use streamed results; stored output wins once saved.
    const evals: (EngineEval | undefined)[] =
      engine && engine.evals.length === n && !(analysing && liveEvals && Object.keys(liveEvals).length)
        ? engine.evals
        : Array.from({ length: n }, (_, i) => liveEvals?.[i] ?? engine?.evals[i]);
    const winsWhite = evals.map((e) => (e ? evalWinWhite(e) : undefined));
    return {
      ...base,
      evals,
      winsWhite,
      opening: a.opening as OpeningOutput | undefined,
      phase: a.phase as PhaseOutput | undefined,
      material: a.material as MaterialOutput | undefined,
      tablebase: a.tablebase as TablebaseOutput | undefined,
      classify: a.classify as ClassifyOutput | undefined,
      accuracy: a.accuracy as AccuracyOutput | undefined,
      tactics: a.tactics as TacticsOutput | undefined,
      time: a.time as TimeOutput | undefined,
      keyMoments: a.keyMoments as KeyMomentsOutput | undefined,
      explain: a.explain as ExplainOutput | undefined,
      analysing,
      complete: !analysing && !!a.summary && !!base.game.analysedAt,
      outdated,
    };
  }, [base, annotations, outdated, analysing, liveEvals]);
}

/**
 * Re-runs the passes of a reviewed game that a newer Margin computes
 * differently, once, when the game is opened. Usually that takes seconds;
 * when the engine's part changed, as long as a new review.
 */
export function useRefreshOutdated(data: ReviewData | null | undefined): void {
  const id = data?.game.id;
  const busy = useAnalysis((s) => !!id && (s.currentId === id || s.queue.includes(id)));
  const failed = useAnalysis((s) => !!id && !!s.errors[id]);
  const enqueue = useAnalysis((s) => s.enqueue);
  const preset = useSettings((s) => s.values.enginePreset);
  const done = useRef(false);
  const ready = !!data && shouldRefresh(data.game, data.outdated, (preset as EnginePreset | undefined) ?? 'fast');
  useEffect(() => {
    if (done.current || !ready || busy || failed || !id) return;
    done.current = true;
    enqueue([id], { front: true });
  }, [ready, busy, failed, id, enqueue]);
}
