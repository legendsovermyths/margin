import type { EvalPosition } from '../engine/requests';
import type { EngineEval, EngineLimits, EnginePreset, Game, Ply, TablebaseResult } from '../types';

export type PositionRequest = EvalPosition;

export interface AnalysisSettings {
  preset: EnginePreset;
  limits: EngineLimits;
  multipv: number;
  /**
   * Grade each player on a win% curve fitted to their rating from the game
   * headers (see curveForRating). Classification only, never accuracy.
   */
  ratingAware: boolean;
}

/** Side-effecting capabilities a pass may use. Implemented by the renderer. */
export interface PassServices {
  /**
   * Evaluate positions (cached where possible). `onEach` fires as results arrive, in any order.
   * `extra` marks positions that are not the game's own (the threat check), so they don't
   * show up as the game's live evaluations while a review runs.
   */
  evaluate(positions: PositionRequest[], onEach?: (index: number, ev: EngineEval) => void, signal?: AbortSignal, extra?: boolean): Promise<EngineEval[]>;
  probeTablebase(fen: string): Promise<TablebaseResult | null>;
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
