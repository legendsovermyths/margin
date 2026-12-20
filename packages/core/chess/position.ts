import { Chess, castlingSide, normalizeMove, type Position } from 'chessops/chess';
import { makeFen, parseFen, INITIAL_FEN } from 'chessops/fen';
import { makeSan } from 'chessops/san';
import { isNormal, type Move, type NormalMove } from 'chessops/types';
import { makeSquare, makeUci, parseUci, squareFile, squareRank } from 'chessops/util';

export { INITIAL_FEN };

/** Cache key for a position: placement, side to move, castling, en passant. */
export function fenKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

export function positionFromFen(fen: string): Chess {
  return Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
}

export function tryPositionFromFen(fen: string): Chess | undefined {
  const setup = parseFen(fen);
  if (setup.isErr) return undefined;
  const pos = Chess.fromSetup(setup.value);
  return pos.isOk ? pos.value : undefined;
}

export function fenOf(pos: Position): string {
  return makeFen(pos.toSetup());
}

/**
 * chessops represents castling as king-takes-rook (e1h1). Stockfish and most
 * tools use the standard king-two-squares form (e1g1). Convert to standard.
 */
export function standardUci(pos: Position, move: Move): string {
  if (isNormal(move)) {
    const side = castlingSide(pos, move);
    if (side) {
      const rank = squareRank(move.from);
      const file = side === 'h' ? 6 : 2;
      return makeSquare(move.from) + makeSquare(rank * 8 + file);
    }
  }
  return makeUci(move);
}

/** Parse a standard UCI move string into a legal chessops move for `pos`. */
export function legalMoveFromUci(pos: Position, uci: string): NormalMove | undefined {
  const m = parseUci(uci);
  if (!m || !isNormal(m)) return undefined;
  const normalised = normalizeMove(pos, m);
  if (!isNormal(normalised) || !pos.isLegal(normalised)) return undefined;
  return normalised;
}

export function sanOfUci(fen: string, uci: string): string | undefined {
  const pos = tryPositionFromFen(fen);
  if (!pos) return undefined;
  const m = legalMoveFromUci(pos, uci);
  return m ? makeSan(pos, m) : undefined;
}

/** Convert a UCI principal variation into SAN, stopping at the first illegal move. */
export function pvToSan(fen: string, pv: readonly string[], max = pv.length): string[] {
  const pos = tryPositionFromFen(fen);
  if (!pos) return [];
  const out: string[] = [];
  for (const uci of pv.slice(0, max)) {
    const m = legalMoveFromUci(pos, uci);
    if (!m) break;
    out.push(makeSan(pos, m));
    pos.play(m);
  }
  return out;
}

/** Positions reached by playing the PV (fens[0] = start). */
export function pvPositions(fen: string, pv: readonly string[], max = pv.length): Chess[] {
  const pos = tryPositionFromFen(fen);
  if (!pos) return [];
  const out: Chess[] = [pos.clone()];
  for (const uci of pv.slice(0, max)) {
    const m = legalMoveFromUci(pos, uci);
    if (!m) break;
    pos.play(m);
    out.push(pos.clone());
  }
  return out;
}

export function squareName(sq: number): string {
  return makeSquare(sq);
}

export function fileOf(sq: number): number {
  return squareFile(sq);
}

export function legalMoveCount(pos: Position): number {
  let n = 0;
  for (const [, dests] of pos.allDests()) n += dests.size();
  // Promotions count as four moves each.
  const pawns = pos.board.pieces(pos.turn, 'pawn');
  const lastRank = pos.turn === 'white' ? 7 : 0;
  for (const [from, dests] of pos.allDests()) {
    if (!pawns.has(from)) continue;
    for (const to of dests) if (squareRank(to) === lastRank) n += 3;
  }
  return n;
}
