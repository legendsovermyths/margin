import type { Game } from '@margin/core/types';
import { gameKey } from '@margin/core/chess/gameUrl';
import { parsePgnGames } from '@margin/core/chess/pgn';
import { reviewFormat } from '@margin/core/sync/records';
import { outboxRow, type SyncStore } from '../sync/store';

const movesOf = (g: Game) => (parsePgnGames(g.pgn)[0]?.moves ?? []).map((m) => m.uci).join(' ');

/** The copy fetched from the site knows more (times, ratings) than a pasted one. The same on every device, so they all keep the same copy. */
const keepFirst = (a: Game, b: Game) => Number(a.source === 'pgn') - Number(b.source === 'pgn') || a.id.localeCompare(b.id);

/**
 * Keep one copy of each game that is in the library twice, with its review.
 * Only for the same game by its web address with the same moves: a pasted copy
 * that was edited is a game of its own. Returns how many copies were removed.
 */
export async function mergeDuplicates(store: SyncStore, now = Date.now()): Promise<number> {
  const byKey = new Map<string, Game[]>();
  for (const g of await store.allGames()) {
    const key = gameKey(g.url);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), g]);
  }
  let removed = 0;
  for (const games of byKey.values()) {
    if (games.length < 2) continue;
    const [keep, ...rest] = games.sort(keepFirst) as [Game, ...Game[]];
    const moves = movesOf(keep);
    let { analysedAt, myColor } = keep;
    for (const g of rest) {
      if (movesOf(g) !== moves) continue;
      if (!myColor && g.myColor) {
        myColor = g.myColor;
        await store.remoteSetMyColor(keep.id, myColor);
        await store.outboxPut([outboxRow('games', keep.id, now)]);
      }
      if (!analysedAt && g.analysedAt) {
        analysedAt = g.analysedAt;
        await moveReview(store, g, { ...keep, myColor });
        await store.outboxPut([outboxRow('game_reviews', keep.id, now)]);
      }
      await store.remoteDeleteGame(g.id);
      await store.outboxPut([outboxRow('games', g.id, now), outboxRow('game_reviews', g.id, now)]);
      removed++;
    }
  }
  return removed;
}

async function moveReview(store: SyncStore, from: Game, to: Game): Promise<void> {
  const { annotations, summary, recap } = await store.reviewParts(from.id);
  const about = (s: unknown) => ({ ...(s as object), gameId: to.id, playedAt: to.playedAt, timeClass: to.timeClass, myColor: to.myColor });
  await store.remotePutReview(to.id, {
    format: reviewFormat(annotations),
    gameId: to.id,
    analysedAt: from.analysedAt!,
    analysedWith: from.analysedWith,
    annotations: annotations.map(({ passId, passVersion, stamp, data }) => ({ passId, passVersion, stamp, data: passId === 'summary' ? about(data) : data })),
    ...(summary ? { summary: about(summary) } : {}),
    ...(recap ? { recap: { ...recap, gameId: to.id } } : {}),
  });
}
