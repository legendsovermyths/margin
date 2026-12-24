import { recapFacts, recapStamp, recapText, type RecapFacts } from '@margin/core/recap/recap';
import type { RecapRow } from '../db/rows';
import type { StartInput } from './start';

export interface Recap {
  facts: RecapFacts;
  stamp: string;
  text: string;
}

/** How a reviewed game went, in the model's words when they were written from these very facts. */
export function recapOf(d: Pick<StartInput, 'game' | 'plies' | 'winsWhite' | 'classify' | 'explain'>, row?: RecapRow): Recap | undefined {
  if (!d.classify || !d.explain || d.winsWhite.some((w) => w === undefined)) return undefined;
  const facts = recapFacts({ game: d.game, plies: d.plies, winsWhite: d.winsWhite as readonly number[], moves: d.classify.moves, facts: d.explain.facts });
  if (!facts) return undefined;
  const stamp = recapStamp(facts);
  return { facts, stamp, text: row?.stamp === stamp ? row.text : recapText(facts) };
}
