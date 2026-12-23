import type { Puzzle } from '@margin/core/trainer/puzzles';
import { extendPuzzleLine } from '@margin/core/trainer/extend';
import { evalPosition } from '@margin/core/engine/requests';
import { INTERACTIVE_NODES } from '@margin/core/types';
import { ownPuzzlesFromGame } from '@margin/app/puzzles/own';
import { db } from '../../db/schema';
import { evaluatePositions } from '../../engine/nativeProvider';

export async function buildOwnPuzzles(): Promise<Puzzle[]> {
  const games = await db.games.filter((g) => !!g.analysedAt && !!g.myColor).toArray();
  const out: Puzzle[] = [];
  for (const g of games) {
    const [plies, rows] = await Promise.all([db.plies.where('gameId').equals(g.id).sortBy('index'), db.annotations.where('gameId').equals(g.id).toArray()]);
    out.push(...ownPuzzlesFromGame(g, plies, rows));
  }
  return out;
}

/**
 * Lengthen a puzzle from your games while each next solver move stays the one
 * clear answer (see extendPuzzleLine). Cached per puzzle and engine.
 */
export async function withExtendedLine(p: Puzzle): Promise<Puzzle> {
  if (!p.source) return p;
  const status = await window.margin.engine.status();
  const nodes = INTERACTIVE_NODES;
  const engine = `${status.version ?? 'unknown'}@${nodes}`;
  const cached = await db.ownPuzzleLines.get(p.id);
  if (cached && cached.engine === engine) return { ...p, moves: cached.moves };
  try {
    const moves = await extendPuzzleLine(p.fen, p.moves, (fens, multipv) =>
      evaluatePositions(
        fens.map(evalPosition),
        { limits: { nodes }, multipv, version: status.version ?? 'unknown' },
      ),
    );
    await db.ownPuzzleLines.put({ id: p.id, moves, engine });
    return { ...p, moves };
  } catch {
    return p;
  }
}
