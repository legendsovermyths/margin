import { parseFen } from 'chessops/fen';
import { Chess } from 'chessops/chess';
import { tryPositionFromFen } from '@margin/core/chess/position';
import { parsePlacement, type Placement } from '../../board/fen';
import type { PieceCode } from '../../board/types';

// The board editor's position logic (the desktop's BoardEditor, without chessground).

export const EMPTY_BOARD = '8/8/8/8/8/8/8/8';

const TO_FEN: Record<PieceCode, string> = { wK: 'K', wQ: 'Q', wR: 'R', wB: 'B', wN: 'N', wP: 'P', bK: 'k', bQ: 'q', bR: 'r', bB: 'b', bN: 'n', bP: 'p' };

/** The placement field of a FEN for 64 squares (a1 = 0). */
export function boardFen(placement: Placement): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '';
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = placement[f + r * 8];
      if (!p) empty++;
      else {
        if (empty) row += String(empty);
        empty = 0;
        row += TO_FEN[p];
      }
    }
    if (empty) row += String(empty);
    rows.push(row);
  }
  return rows.join('/');
}

export function editorFen(board: string, turn: 'w' | 'b', castling: string): string {
  return `${board} ${turn} ${castling || '-'} - 0 1`;
}

/** Why a position can't be analysed, or undefined when it can. */
export function validate(fen: string): string | undefined {
  const setup = parseFen(fen);
  if (setup.isErr) return 'This is not a valid board.';
  const pos = Chess.fromSetup(setup.value);
  if (pos.isErr) {
    const m = pos.error.message;
    if (m.includes('KINGS')) return 'Each side needs exactly one king.';
    if (m.includes('PAWNS_ON_BACKRANK')) return 'Pawns cannot stand on the first or last rank.';
    if (m.includes('OPPOSITE_CHECK')) return 'The side not to move is in check.';
    if (m.includes('IMPOSSIBLE_CHECK')) return 'This check could not arise in a game.';
    return 'This position is not legal.';
  }
  return undefined;
}

/** Drop castling rights the position cannot have (e.g. king or rook moved). */
export function normalise(fen: string): string {
  const pos = tryPositionFromFen(fen);
  if (!pos) return fen;
  const parts = fen.split(' ');
  const rights = pos.castles.castlingRights;
  const keep = parts[2]!.split('').filter((c) => {
    const sq = ({ K: 7, Q: 0, k: 63, q: 56 } as Record<string, number>)[c];
    return sq !== undefined && rights.has(sq);
  });
  parts[2] = keep.join('') || '-';
  return parts.join(' ');
}

/** Castling rights with `c` switched, in KQkq order. */
export function toggleCastling(rights: string, c: string): string {
  return 'KQkq'
    .split('')
    .filter((k) => (k === c ? !rights.includes(c) : rights.includes(k)))
    .join('');
}

/** Every piece may go to any square not holding a piece of its own colour. */
export function freeDests(placement: Placement): Map<string, string[]> {
  const out = new Map<string, string[]>();
  placement.forEach((p, from) => {
    if (!p) return;
    const ds: string[] = [];
    for (let to = 0; to < 64; to++) if (to !== from && placement[to]?.[0] !== p[0]) ds.push(squareName(to));
    out.set(squareName(from), ds);
  });
  return out;
}

export function movePiece(placement: Placement, from: number, to: number): Placement {
  const next = [...placement];
  next[to] = next[from] ?? null;
  next[from] = null;
  return next;
}

/** Put `piece` on `sq`, or clear it (`null`). Placing the same piece again removes it. */
export function setSquare(placement: Placement, sq: number, piece: PieceCode | null): Placement {
  const next = [...placement];
  next[sq] = piece && next[sq] === piece ? null : piece;
  return next;
}

/** Fields read from a typed FEN; whatever is missing or unreadable is left out. */
export function readFenInput(text: string): { board?: string; turn?: 'w' | 'b'; castling?: string } {
  const p = text.trim().split(/\s+/);
  const out: { board?: string; turn?: 'w' | 'b'; castling?: string } = {};
  if (p[0] && (p[0] === EMPTY_BOARD || parsePlacement(p[0]).some(Boolean))) out.board = boardFen(parsePlacement(p[0]));
  if (p[1] === 'w' || p[1] === 'b') out.turn = p[1];
  if (p[2] && /^(-|[KQkq]{1,4})$/.test(p[2])) out.castling = p[2] === '-' ? '' : p[2];
  return out;
}

export function squareName(sq: number): string {
  return 'abcdefgh'[sq & 7]! + String((sq >> 3) + 1);
}
