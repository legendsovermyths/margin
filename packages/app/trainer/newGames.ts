import type { Game } from '@margin/core/types';

const DAY = 86_400_000;
const CHECK_EVERY = 30 * 60_000;
let checkedAt = 0;

/** Your newest unreviewed games: up to three, from the last two weeks. */
export function gamesToReview(games: readonly Game[], now: number, max = 3): Game[] {
  return games
    .filter((g) => g.myColor)
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, 10)
    .filter((g) => !g.analysedAt && g.plyCount >= 10 && now - g.playedAt < 14 * DAY)
    .slice(0, max);
}

/**
 * Fetch this month's games from chess.com and review the newest, so training
 * draws on what you just played. Runs in the background when training is
 * opened, at most every half hour; being offline just means no new games.
 */
export async function reviewNewGames(d: { username?: string; importLatest(username: string): Promise<unknown>; games(): Promise<Game[]>; enqueue(ids: string[]): void; now?: number }): Promise<void> {
  const now = d.now ?? Date.now();
  if (now - checkedAt < CHECK_EVERY) return;
  checkedAt = now;
  if (d.username) await d.importLatest(d.username).catch((e: Error) => console.warn('[tactics] new games', e.message));
  const ids = gamesToReview(await d.games(), now).map((g) => g.id);
  if (ids.length) d.enqueue(ids);
}
