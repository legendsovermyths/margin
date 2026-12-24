import type { BoardEnd, EngineEval, EngineLimits, EngineLine } from '../types';
import type { EvalPosition } from './requests';

/** Positions to evaluate with a fixed budget; results may arrive in any order. */
export interface AnalyseJob {
  jobId: string;
  positions: EvalPosition[];
  limits: EngineLimits;
  multipv: number;
  /** A few positions someone is waiting for (a puzzle's explanation): run beside the review queue, not behind it. */
  quick?: boolean;
}

export interface EngineResultEvent {
  jobId: string;
  index: number;
  fenKey: string;
  eval: EngineEval;
}

export interface EngineProgressEvent {
  jobId: string;
  done: number;
  total: number;
  nps?: number;
}

export interface EngineJobDoneEvent {
  jobId: string;
  status: 'done' | 'cancelled' | 'error';
  message?: string;
}

/** Infinite analysis of one position, streamed until stopped or replaced. */
export interface LiveRequest {
  id: string;
  fen: string;
  multipv: number;
  maxDepth?: number;
}

export interface LiveEvent {
  id: string;
  fen: string;
  depth: number;
  nodes?: number;
  nps?: number;
  lines: EngineLine[];
  terminal?: BoardEnd;
  /** The search stopped (by request, depth cap, or terminal position). */
  done: boolean;
}

/** A move for the practice opponent. */
export interface PlayRequest {
  fen: string;
  /** UCI_Elo between 1320 and 3190, or null for full strength. */
  elo: number | null;
  movetimeMs: number;
}
