import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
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
import { outdatedPasses } from '@margin/app/analysis/outdated';
import { db, type CoachRow } from '../../db/schema';
import { passRegistry } from '../../plugins/registry';
import { useAnalysis } from '../../analysis/manager';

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
  /** The coach's validated story and moment comments, when the coach is on. */
  coach?: CoachRow;
  analysing: boolean;
  complete: boolean;
  /** Passes a newer version of Margin computes differently than when this game was reviewed. */
  outdated: string[];
}

export function useReviewData(gameId: string): ReviewData | null | undefined {
  const base = useLiveQuery(async () => {
    const game = await db.games.get(gameId);
    if (!game) return null;
    const plies = await db.plies.where('gameId').equals(gameId).sortBy('index');
    return { game, plies };
  }, [gameId]);
  const rows = useLiveQuery(() => db.annotations.where('gameId').equals(gameId).toArray(), [gameId]);
  const annotations = useMemo(() => (rows ? (Object.fromEntries(rows.map((r) => [r.passId, r.data])) as Record<string, unknown>) : undefined), [rows]);
  const outdated = useMemo(() => outdatedPasses(passRegistry().order(), rows ?? []), [rows]);
  const coach = useLiveQuery(() => db.coach.get(gameId), [gameId]);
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
    const fresh = !analysing;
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
      // A story from an earlier analysis would describe stale facts while re-analysing.
      coach: fresh ? (coach ?? undefined) : undefined,
      analysing,
      complete: fresh && !!a.summary && !!base.game.analysedAt,
      outdated,
    };
  }, [base, annotations, outdated, coach, analysing, liveEvals]);
}
