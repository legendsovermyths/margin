import type { EngineEval } from '@margin/core/types';

/** A cached evaluation that is at least as thorough as requested. */
export function satisfies(ev: EngineEval, want: { nodes?: number; depth?: number; multipv: number; version: string }): boolean {
  if (ev.terminal) return true;
  if (ev.engine !== 'stockfish' || ev.version !== want.version) return false;
  if (ev.multipv < want.multipv) return false;
  if (want.nodes && (ev.limits.nodes ?? 0) < want.nodes) return false;
  if (want.depth && ev.depth < want.depth) return false;
  return true;
}
