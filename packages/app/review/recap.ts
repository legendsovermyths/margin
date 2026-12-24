import { checkRecap } from '@margin/core/recap/check';
import { recapFacts, recapRequest, recapStamp, recapText, type RecapFacts, type RecapRequest } from '@margin/core/recap/recap';
import type { RecapRow } from '../db/rows';
import type { StartInput } from './start';

export interface Recap {
  facts: RecapFacts;
  /** The game as the model is sent it. */
  request: RecapRequest;
  stamp: string;
  text: string;
  /** The text is still Margin's own, and nobody has been asked for a better one. */
  unasked: boolean;
}

/** How a reviewed game went, in the model's words when they were written from these very facts. */
export function recapOf(d: Pick<StartInput, 'game' | 'plies' | 'winsWhite' | 'classify' | 'explain'>, row?: RecapRow): Recap | undefined {
  if (!d.classify || !d.explain || d.winsWhite.some((w) => w === undefined)) return undefined;
  const g = { game: d.game, plies: d.plies, winsWhite: d.winsWhite as readonly number[], moves: d.classify.moves, facts: d.explain.facts };
  const facts = recapFacts(g);
  if (!facts) return undefined;
  const stamp = recapStamp(facts);
  const mine = row?.stamp === stamp ? row : undefined;
  return { facts, request: recapRequest(g, facts), stamp, text: mine?.text ?? recapText(facts), unasked: !mine };
}

/** Games asked about while the app runs, so an answer that didn't come isn't asked for on every visit. */
const asked = new Set<string>();

/**
 * Have the model tell the game, and check what it says against the facts. A
 * refused text is asked for once more with the reason; after that Margin's own
 * wording is kept for good. Undefined when nobody answered (offline, over the
 * daily limit): it is asked for again the next time the app runs.
 */
export async function askForRecap(gameId: string, r: Recap, summarise: (g: RecapRequest) => Promise<{ text: string; model: string }>): Promise<RecapRow | undefined> {
  const key = `${gameId}|${r.stamp}`;
  if (asked.has(key)) return undefined;
  asked.add(key);
  let retry: string | undefined;
  try {
    for (let i = 0; i < 2; i++) {
      const { text, model } = await summarise({ ...r.request, ...(retry ? { retry } : {}) });
      const verdict = checkRecap(text, r.facts);
      if (verdict.ok) return { gameId, stamp: r.stamp, model, text: text.trim(), createdAt: Date.now() };
      retry = verdict.reason;
    }
    return { gameId, stamp: r.stamp, model: 'margin', text: recapText(r.facts), createdAt: Date.now() };
  } catch {
    return undefined;
  }
}
