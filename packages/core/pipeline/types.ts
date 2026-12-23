import type { Level } from '../level/rating';
import type { EvalPosition } from '../engine/requests';
import type { EngineEval, EngineLimits, EnginePreset, Game, Ply, TablebaseResult } from '../types';

export type PositionRequest = EvalPosition;

export interface AnalysisSettings {
  preset: EnginePreset;
  /** The first look at every position. */
  quick: EngineLimits;
  /** What a grade rests on: every doubtful move is searched again with this. */
  limits: EngineLimits;
  /** The second opinion on a move that is nearly or really an error (the duel pass). */
  duel: EngineLimits;
  multipv: number;
  /**
   * Whose standard moves are judged by (see core/level). It changes grades and
   * awards, never accuracy.
   */
  level: Level;
}

export interface EvaluateOptions {
  /** These aren't the game's own positions (a threat check, a duel), so they aren't shown as its live evaluations. */
  extra?: boolean;
  /** Default: `settings.limits`. */
  limits?: EngineLimits;
  /** Where in the game each position is, when they aren't all of it from the start. */
  at?: readonly number[];
}

/** Side-effecting capabilities a pass may use. Implemented by the renderer. */
export interface PassServices {
  /**
   * Evaluate positions (cached where possible). `onEach` fires as results arrive, in any order.
   * Only an evaluation made with exactly these limits may be reused, or a game's grades would
   * depend on what else had been analysed before.
   */
  evaluate(positions: PositionRequest[], onEach?: (index: number, ev: EngineEval) => void, signal?: AbortSignal, opts?: EvaluateOptions): Promise<EngineEval[]>;
  /** How likely players of the given ratings (Lichess scale) are to play each legal move. Absent when the model isn't available. */
  humanMoves?(positions: readonly { fen: string; self: number; opponent: number }[]): Promise<Record<string, number>[]>;
  probeTablebase(fen: string): Promise<TablebaseResult | null>;
  /** The plies whose grade is still in doubt, as that changes, so the review can show them as being checked. */
  onChecking?(plies: number[]): void;
  settings: AnalysisSettings;
}

export interface PassContext {
  game: Game;
  plies: Ply[];
  /** Output of an upstream pass (must be listed in `requires`). */
  get<T>(passId: string): T;
  services: PassServices;
  signal: AbortSignal;
  progress(fraction: number, label?: string): void;
}

/**
 * One analysis step. Passes form a DAG through `requires`; the runner caches
 * each output under `(gameId, id)` stamped with `version` and `cacheKey`.
 */
export interface AnalysisPass<T = unknown> {
  id: string;
  version: number;
  requires: readonly string[];
  /** Human label for progress UI. */
  label: string;
  /** Extra cache discriminator, e.g. the engine preset. */
  cacheKey?(ctx: Pick<PassContext, 'services' | 'game'>): string;
  run(ctx: PassContext): Promise<T>;
}

export interface StoredPassOutput<T = unknown> {
  stamp: string;
  data: T;
}

/** Persistence for pass outputs. */
export interface AnnotationStore {
  load(gameId: string, passId: string): Promise<StoredPassOutput | undefined>;
  save(gameId: string, passId: string, version: number, stamp: string, data: unknown): Promise<void>;
}

export interface RunProgress {
  passId: string;
  label: string;
  /** 0..1 within this pass. */
  fraction: number;
  /** 0..1 over the whole run. */
  overall: number;
  detail?: string;
}
