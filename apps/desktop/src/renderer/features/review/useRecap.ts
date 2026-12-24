import { useEffect, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { recapOf, type Recap } from '@margin/app/review/recap';
import { db } from '../../db/schema';
import { useApp } from '../../lib/appState';
import type { ReviewData } from './useReviewData';

/** Asked once per game and set of facts while the app runs; a refusal isn't asked again. */
const asked = new Set<string>();

/** Two or three lines on how the game went. The model's wording, when it is on, replaces Margin's once it arrives. */
export function useRecap(data: ReviewData): Recap | undefined {
  const { id } = data.game;
  const row = useLiveQuery(async () => (await db.recaps.get(id)) ?? null, [id]);
  const { complete, game, plies, winsWhite, classify, explain } = data;
  const recap = useMemo(() => (complete && row !== undefined ? recapOf({ game, plies, winsWhite, classify, explain }, row ?? undefined) : undefined), [complete, row, game, plies, winsWhite, classify, explain]);
  const on = useApp((s) => !!s.settings?.llm.enabled && s.settings.llm.hasKey);
  const missing = on && recap && row?.stamp !== recap.stamp ? recap : undefined;
  useEffect(() => {
    if (!missing || asked.has(`${id}|${missing.stamp}`)) return;
    asked.add(`${id}|${missing.stamp}`);
    void window.margin.llm.recap(missing.facts).then(async (r) => {
      if (r.status === 'ok') await db.recaps.put({ gameId: id, stamp: missing.stamp, model: r.model, text: r.text, createdAt: Date.now() });
      else if (r.status === 'error') {
        asked.delete(`${id}|${missing.stamp}`);
        console.warn(`[recap] ${r.message}`);
      }
    });
  }, [id, missing]);
  return recap;
}
