import type { Puzzle } from '@margin/core/trainer/puzzles';
import { extendPuzzleLine } from '@margin/core/trainer/extend';
import { getStore } from '../../data/store';
import { TACTICS_NODES, evaluate, tacticsEngineVersion } from './engine';

/**
 * Lengthen a puzzle from your games while each next solver move stays the one
 * clear answer (see extendPuzzleLine). Cached per puzzle and engine, in the
 * same synced table as the desktop's.
 */
export async function withExtendedLine(p: Puzzle, signal?: AbortSignal): Promise<Puzzle> {
  if (!p.source) return p;
  try {
    const store = await getStore();
    const engine = `${await tacticsEngineVersion()}@${TACTICS_NODES}`;
    const cached = await store.getOwnLine(p.id);
    if (cached && cached.engine === engine) return { ...p, moves: cached.moves };
    const moves = await extendPuzzleLine(p.fen, p.moves, (fens, multipv) => evaluate(fens, multipv, signal));
    await store.putOwnLine({ id: p.id, moves, engine });
    return { ...p, moves };
  } catch {
    return p;
  }
}
