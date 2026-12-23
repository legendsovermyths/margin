import type { Chess } from 'chessops/chess';
import type { Role } from 'chessops/types';
import { chessgroundDests } from 'chessops/compat';
import { parseUci } from 'chessops/util';
import { positionFromFen, standardUci } from '../chess/position';

/**
 * Input and output of Maia-3, a model of the move a human of a given rating
 * would play (github.com/CSSLab/maia3, AGPL-3.0; the encoding is re-implemented
 * from its description and checked against the original, see bench/human.ts).
 *
 * The board is always seen from the side to move: with Black to move it is
 * mirrored top to bottom and the colours swap. Each square is one token of 12
 * numbers: own pawn, knight, bishop, rook, queen, king, then the opponent's.
 */
export const SQUARES = 64;
export const CHANNELS = 12;
export const TOKENS = SQUARES * CHANNELS;
/** 64×64 from–to pairs, then promotions: 8 files × 8 files × queen, rook, bishop, knight. */
export const MOVES = 64 * 64 + 8 * 8 * 4;

const ROLES: Role[] = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
const PROMOTIONS: Role[] = ['queen', 'rook', 'bishop', 'knight'];
const LETTER: Partial<Record<Role, string>> = { queen: 'q', rook: 'r', bishop: 'b', knight: 'n' };

/** Write a position's tokens at `offset`. */
export function encodeBoard(pos: Chess, out: Float32Array, offset = 0): void {
  out.fill(0, offset, offset + TOKENS);
  const flip = pos.turn === 'white' ? 0 : 56;
  for (const sq of pos.board.occupied) {
    const p = pos.board.get(sq)!;
    out[offset + (sq ^ flip) * CHANNELS + ROLES.indexOf(p.role) + (p.color === pos.turn ? 0 : 6)] = 1;
  }
}

/** Legal moves in standard UCI, each with its place in the model's output. */
export function legalMoveIndices(pos: Chess): { uci: string; index: number }[] {
  const flip = pos.turn === 'white' ? 0 : 56;
  const last = pos.turn === 'white' ? '8' : '1';
  const seen = new Map<string, number>();
  for (const [from, dests] of chessgroundDests(pos)) {
    for (const to of dests) {
      const move = parseUci(`${from}${to}`);
      if (!move || !('from' in move)) continue;
      if (pos.board.getRole(move.from) === 'pawn' && to[1] === last) {
        PROMOTIONS.forEach((promotion, k) => seen.set(`${from}${to}${LETTER[promotion]}`, 4096 + ((move.from & 7) * 8 + (move.to & 7)) * 4 + k));
        continue;
      }
      // chessgroundDests offers castling in both notations; keep the standard one.
      const uci = standardUci(pos, move);
      const std = parseUci(uci)!;
      if ('from' in std) seen.set(uci, (std.from ^ flip) * 64 + (std.to ^ flip));
    }
  }
  return [...seen].map(([uci, index]) => ({ uci, index }));
}

export interface HumanInput {
  tokens: Float32Array;
  /** Lichess ratings of the side to move and the opponent, one per position. */
  self: Float32Array;
  opponent: Float32Array;
}

export function encodeBatch(items: readonly { fen: string; self: number; opponent: number }[]): HumanInput {
  const tokens = new Float32Array(items.length * TOKENS);
  items.forEach((x, i) => encodeBoard(positionFromFen(x.fen), tokens, i * TOKENS));
  return { tokens, self: Float32Array.from(items, (x) => x.self), opponent: Float32Array.from(items, (x) => x.opponent) };
}

/** How likely each legal move is, from the model's raw output for one position. */
export function moveProbabilities(fen: string, logits: ArrayLike<number>, offset = 0): Record<string, number> {
  const moves = legalMoveIndices(positionFromFen(fen));
  const max = Math.max(...moves.map((m) => logits[offset + m.index]!));
  const exp = moves.map((m) => Math.exp(logits[offset + m.index]! - max));
  const sum = exp.reduce((a, b) => a + b, 0);
  return Object.fromEntries(moves.map((m, i) => [m.uci, exp[i]! / sum]));
}
