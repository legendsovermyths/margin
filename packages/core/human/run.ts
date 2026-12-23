import { encodeBatch, moveProbabilities, MOVES, type HumanInput } from './encode';

export interface HumanQuery {
  fen: string;
  /** Lichess ratings of the side to move and the opponent. */
  self: number;
  opponent: number;
}

const BATCH = 8;

/** How likely each legal move is for these players. `model` returns MOVES raw numbers per position. */
export async function humanMoveProbabilities(items: readonly HumanQuery[], model: (input: HumanInput, count: number) => Promise<ArrayLike<number>>): Promise<Record<string, number>[]> {
  const out: Record<string, number>[] = [];
  for (let k = 0; k < items.length; k += BATCH) {
    const batch = items.slice(k, k + BATCH);
    const logits = await model(encodeBatch(batch), batch.length);
    batch.forEach((b, i) => out.push(moveProbabilities(b.fen, logits, i * MOVES)));
  }
  return out;
}
