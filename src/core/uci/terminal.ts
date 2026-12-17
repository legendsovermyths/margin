import type { EngineEval } from '@shared/types';
import { tryPositionFromFen } from '../chess/position';
import { MATED_CP } from './parse';

/**
 * Synthetic evaluation for positions where the game is over. The engine is
 * not consulted for these. Returns undefined if the position is not terminal.
 */
export function terminalEval(fen: string): EngineEval | undefined {
  const pos = tryPositionFromFen(fen);
  if (!pos) return undefined;
  const base = { engine: 'rules', version: '1', limits: {}, multipv: 1, depth: 0 };
  if (pos.isCheckmate()) {
    const cpWhite = pos.turn === 'white' ? -MATED_CP : MATED_CP;
    return { ...base, terminal: 'checkmate', lines: [{ rank: 1, cpWhite, pvUci: [] }] };
  }
  if (pos.isStalemate()) return { ...base, terminal: 'stalemate', lines: [{ rank: 1, cpWhite: 0, pvUci: [] }] };
  if (pos.isInsufficientMaterial()) return { ...base, terminal: 'insufficient', lines: [{ rank: 1, cpWhite: 0, pvUci: [] }] };
  return undefined;
}
