import { ENGINE_PRESETS, type EnginePreset, type Game } from '@margin/core/types';

/** Passes whose stored output an older version of the pass made: a re-run refreshes just those (and what depends on them). */
export function outdatedPasses(passes: readonly { id: string; version: number }[], rows: readonly { passId: string; passVersion: number }[]): string[] {
  const current = new Map(passes.map((p) => [p.id, p.version]));
  return rows.filter((r) => current.has(r.passId) && current.get(r.passId) !== r.passVersion).map((r) => r.passId);
}

/**
 * Should opening this reviewed game bring its review up to date? Not when
 * that would replace it with a shallower one: a review made on the desktop
 * stays as it is on a phone set to Fast.
 */
export function shouldRefresh(game: Pick<Game, 'analysedAt' | 'analysedWith'>, outdated: readonly string[], preset: EnginePreset): boolean {
  if (!game.analysedAt || !outdated.length) return false;
  const made = (game.analysedWith ?? 'fast') as EnginePreset;
  // Positions have to be searched again anyway when the engine pass is outdated, so more depth is welcome.
  return outdated.includes('engine') ? ENGINE_PRESETS[preset].nodes >= (ENGINE_PRESETS[made]?.nodes ?? 0) : preset === made;
}
