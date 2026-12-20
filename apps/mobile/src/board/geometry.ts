// Squares are numbered like chessops: a1 = 0, b1 = 1, …, h8 = 63.
// Everything here may run on the UI thread, hence the 'worklet' directives.
import type { Key } from './types';

export const FILES = 'abcdefgh';

export function keyToSquare(key: string): number {
  'worklet';
  const file = key.charCodeAt(0) - 97;
  const rank = key.charCodeAt(1) - 49;
  if (file < 0 || file > 7 || rank < 0 || rank > 7 || key.length !== 2) return -1;
  return file + rank * 8;
}

export function squareToKey(sq: number): Key {
  'worklet';
  return (FILES[sq & 7] + String((sq >> 3) + 1)) as Key;
}

/** Column (0 = left) and row (0 = top) of a square as drawn for the given orientation. */
export function squareToCell(sq: number, white: boolean): { col: number; row: number } {
  'worklet';
  const file = sq & 7;
  const rank = sq >> 3;
  return white ? { col: file, row: 7 - rank } : { col: 7 - file, row: rank };
}

/** Top-left corner of a square in points. `s` is the square size. */
export function squareOrigin(sq: number, white: boolean, s: number): { x: number; y: number } {
  'worklet';
  const file = sq & 7;
  const rank = sq >> 3;
  return white ? { x: file * s, y: (7 - rank) * s } : { x: (7 - file) * s, y: rank * s };
}

export function squareCenter(sq: number, white: boolean, s: number): { x: number; y: number } {
  'worklet';
  const o = squareOrigin(sq, white, s);
  return { x: o.x + s / 2, y: o.y + s / 2 };
}

/** The square under a point on a board of edge `size`, or -1 outside the board. */
export function pointToSquare(x: number, y: number, white: boolean, size: number): number {
  'worklet';
  if (!(x >= 0 && y >= 0 && x < size && y < size)) return -1;
  const s = size / 8;
  const col = Math.min(7, Math.floor(x / s));
  const row = Math.min(7, Math.floor(y / s));
  return white ? col + (7 - row) * 8 : 7 - col + row * 8;
}
