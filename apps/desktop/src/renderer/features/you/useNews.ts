import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CHESSCOM_STATS, gameNews, type GameNews } from '@margin/app/journey/journey';
import type { ChesscomStats } from '@margin/core/journey/ratings';
import type { Game } from '@margin/core/types';
import { db } from '../../db/schema';

/** What one of your games did for you: the rating it brought, and the milestone it was. */
export function useNews(game: Game): GameNews {
  const games = useLiveQuery(() => db.games.toArray(), []);
  const summaries = useLiveQuery(() => db.gameSummary.toArray(), []);
  const chesscom = useLiveQuery(async () => (await db.meta.get(CHESSCOM_STATS))?.value as ChesscomStats | undefined, []);
  return useMemo(() => (games && summaries ? gameNews(game, games, summaries, chesscom) : {}), [games, summaries, game, chesscom]);
}
