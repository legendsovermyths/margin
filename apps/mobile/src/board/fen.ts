import type { PieceCode } from './pieces/types';

/** 64 squares (a1 = 0 … h8 = 63), each a piece code or null. */
export type Placement = (PieceCode | null)[];

export const PIECE_CODES: readonly PieceCode[] = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];

const FROM_FEN: Record<string, PieceCode> = {
  K: 'wK', Q: 'wQ', R: 'wR', B: 'wB', N: 'wN', P: 'wP',
  k: 'bK', q: 'bQ', r: 'bR', b: 'bB', n: 'bN', p: 'bP',
};

/** Reads the placement field of a FEN; anything unreadable yields an empty board. */
export function parsePlacement(fen: string): Placement {
  const out: Placement = new Array(64).fill(null);
  const rows = fen.trim().split(/\s+/)[0]?.split('/') ?? [];
  if (rows.length !== 8) return out;
  for (let r = 0; r < 8; r++) {
    let file = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') file += Number(ch);
      else if (FROM_FEN[ch] && file < 8) {
        out[file + (7 - r) * 8] = FROM_FEN[ch];
        file++;
      } else if (ch !== '~') return new Array(64).fill(null);
    }
  }
  return out;
}

export function turnOf(fen: string): 'white' | 'black' {
  return fen.trim().split(/\s+/)[1] === 'b' ? 'black' : 'white';
}

export function findKing(placement: Placement, color: 'white' | 'black'): number {
  return placement.indexOf(color === 'white' ? 'wK' : 'bK');
}
