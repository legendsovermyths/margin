import { withinSet, type Attempt, type RushKind } from './puzzles';

/** A rush: as many puzzles as you can, each harder than the last, until time runs out or the third miss. */

export const RUSH_MISSES = 3;
export const RUSH_LABEL: Record<RushKind, string> = { '3': '3 minutes', '5': '5 minutes', open: 'No clock' };

/** Patterns worth drilling for speed. */
export const RUSH_THEMES = ['fork', 'pin', 'skewer', 'discoveredAttack', 'hangingPiece', 'mateIn1', 'mateIn2', 'backRankMate', 'smotheredMate'];

/** "2:41" */
export const clock = (ms: number): string => `${Math.floor(Math.ceil(ms / 1000) / 60)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, '0')}`;

export const rushMs = (kind: RushKind): number | undefined => (kind === 'open' ? undefined : Number(kind) * 60_000);

/** The rating of the next puzzle: a comfortable start, reaching your level after about a dozen. */
export const rushRating = (level: number, solved: number): number => withinSet(level - 500 + 40 * solved);

/** Your best score for this kind of rush, leaving out `except` (the one just played). */
export function rushBest(attempts: readonly Attempt[], kind: RushKind, theme?: string, except?: string): number | undefined {
  const scores = new Map<string, number>();
  for (const a of attempts) {
    const r = a.rush;
    if (r && r.kind === kind && r.theme === theme && r.id !== except) scores.set(r.id, (scores.get(r.id) ?? 0) + (a.solved ? 1 : 0));
  }
  return scores.size ? Math.max(...scores.values()) : undefined;
}
