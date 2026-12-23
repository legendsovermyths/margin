import type { BoardEnd, DrawnBy, EngineEval } from '../types';
import { tryPositionFromFen } from '../chess/position';
import { MATED_CP } from './parse';

const RULES = { engine: 'rules', version: '1', limits: {}, multipv: 1, depth: 0 };

/** The evaluation of a position the game was drawn in by repetition or the 50-move rule. */
export function drawnEval(by: DrawnBy): EngineEval {
  return { ...RULES, terminal: by, lines: [{ rank: 1, cpWhite: 0, pvUci: [] }] };
}

/**
 * Synthetic evaluation for positions where the game is over. The engine is
 * not consulted for these. Returns undefined if the position is not terminal.
 */
export function terminalEval(fen: string): (EngineEval & { terminal: BoardEnd }) | undefined {
  const pos = tryPositionFromFen(fen);
  if (!pos) return undefined;
  const base = RULES;
  if (pos.isCheckmate()) {
    const cpWhite = pos.turn === 'white' ? -MATED_CP : MATED_CP;
    return { ...base, terminal: 'checkmate', lines: [{ rank: 1, cpWhite, pvUci: [] }] };
  }
  if (pos.isStalemate()) return { ...base, terminal: 'stalemate', lines: [{ rank: 1, cpWhite: 0, pvUci: [] }] };
  if (pos.isInsufficientMaterial()) return { ...base, terminal: 'insufficient', lines: [{ rank: 1, cpWhite: 0, pvUci: [] }] };
  return undefined;
}
