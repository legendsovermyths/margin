import { attacks } from 'chessops/attacks';
import type { Board } from 'chessops/board';
import { SquareSet } from 'chessops/squareSet';
import type { Color as CColor, Role, Square } from 'chessops/types';
import { makeSquare, parseSquare } from 'chessops/util';
import { PIECE_VALUE, pawnStructure } from '../chess/material';
import { tryPositionFromFen } from '../chess/position';
import { attackersTo, hangingPieces, see } from '../chess/see';

const other = (c: CColor): CColor => (c === 'white' ? 'black' : 'white');
const LETTER: Record<Role, string> = { king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: '' };
const NAME: Record<Role, string> = { king: 'king', queen: 'queen', rook: 'rook', bishop: 'bishop', knight: 'knight', pawn: 'pawn' };

export interface Toucher {
  square: string;
  /** "Bg4", or just the square for a pawn. */
  name: string;
  /** It bears on the square but may not capture there: that would leave or put its king in check. */
  held: boolean;
}

/** One piece looked at closely. */
export interface Inspection {
  square: string;
  /** "Nf3" */
  name: string;
  attackers: Toucher[];
  defenders: Toucher[];
  /** "can be won", "is safe" … follows the piece's name. */
  verdict: string;
  /** The opponent can take it and come out ahead. */
  loose: boolean;
}

/** What attacks and defends the piece on a square, and whether taking it pays. Undefined for an empty square. */
export function inspectSquare(fen: string, square: string): Inspection | undefined {
  const board = tryPositionFromFen(fen)?.board;
  const sq = parseSquare(square);
  const piece = sq === undefined ? undefined : board?.get(sq);
  if (!board || sq === undefined || !piece) return undefined;
  const list = (color: CColor): Toucher[] =>
    [...attackersTo(board, sq, color)]
      .map((from) => ({ square: makeSquare(from), name: `${LETTER[board.getRole(from)!]}${makeSquare(from)}`, held: !mayCapture(board, from, sq), value: board.getRole(from) === 'king' ? 99 : PIECE_VALUE[board.getRole(from)!] }))
      .sort((a, b) => a.value - b.value || a.square.localeCompare(b.square))
      .map(({ value: _value, ...t }) => t);
  const attackers = list(other(piece.color));
  const defenders = list(piece.color);
  const base = { square, name: `${LETTER[piece.role]}${square}`, attackers, defenders };
  if (piece.role === 'king') return { ...base, defenders: [], verdict: attackers.length ? 'is in check' : 'is not attacked', loose: false };
  if (!attackers.length) return { ...base, verdict: defenders.length ? 'is not attacked' : 'is not attacked, nor defended', loose: false };
  if (attackers.every((a) => a.held)) return { ...base, verdict: 'is safe: nothing may take it', loose: false };
  const held = SquareSet.empty().union([...attackers, ...defenders].filter((t) => t.held).reduce((s, t) => s.with(parseSquare(t.square)!), SquareSet.empty()));
  const gain = see(board, sq, other(piece.color), held);
  return { ...base, verdict: gain >= PIECE_VALUE[piece.role] ? 'can be won' : gain > 0 ? 'can be taken at a profit' : 'is safe: taking it gains nothing', loose: gain > 0 };
}

/** Would the piece's own king be out of check after it captures there? */
function mayCapture(board: Board, from: Square, to: Square): boolean {
  const piece = board.get(from)!;
  const after = board.clone();
  after.take(from);
  after.set(to, piece);
  const king = after.kingOf(piece.color);
  return king === undefined || attackersTo(after, king, other(piece.color)).isEmpty();
}

export type HighlightKind = 'loose' | 'pins' | 'pawns';

export interface Highlights {
  /** bad: red; warn: yellow; good: green. */
  marks: { square: string; tone: 'bad' | 'warn' | 'good' }[];
  arrows: { from: string; to: string }[];
  /** What is marked, in a few words. */
  text: string;
}

/** One theme of a position, marked on the board. */
export function highlight(fen: string, kind: HighlightKind): Highlights {
  const board = tryPositionFromFen(fen)?.board;
  if (!board) return { marks: [], arrows: [], text: '' };
  return kind === 'loose' ? loosePieces(board) : kind === 'pins' ? pins(board) : pawns(board);
}

function loosePieces(board: Board): Highlights {
  const marks: Highlights['marks'] = [];
  for (const color of ['white', 'black'] as const) {
    const won = new Set(hangingPieces(board, color).map((h) => h.square));
    for (const sq of won) marks.push({ square: makeSquare(sq), tone: 'bad' });
    const home = SquareSet.fromRank(color === 'white' ? 0 : 7);
    for (const sq of board[color].diff(board.king).diff(board.pawn)) {
      // Rooks at home are rarely defended and rarely a target.
      if (won.has(sq) || (board.rook.has(sq) && home.has(sq))) continue;
      if (attackersTo(board, sq, color).isEmpty()) marks.push({ square: makeSquare(sq), tone: 'warn' });
    }
  }
  const has = (t: string) => marks.some((m) => m.tone === t);
  return { marks, arrows: [], text: [has('bad') && 'Red can be won', has('warn') && 'yellow is undefended'].filter(Boolean).join(', ').replace(/^y/, 'Y') || 'No loose pieces' };
}

function pins(board: Board): Highlights {
  const out: Highlights = { marks: [], arrows: [], text: '' };
  const said: string[] = [];
  for (const color of ['white', 'black'] as const) {
    const enemy = board[other(color)];
    for (const from of board[color].intersect(board.bishop.union(board.rook).union(board.queen))) {
      const slider = board.get(from)!;
      const seen = attacks(slider, from, board.occupied);
      for (const pinned of seen.intersect(enemy).diff(board.king)) {
        const role = board.getRole(pinned)!;
        for (const behind of attacks(slider, from, board.occupied.without(pinned)).diff(seen).intersect(enemy)) {
          const target = board.getRole(behind)!;
          const toKing = target === 'king';
          // A pin to anything but the king matters only if giving that piece up would cost something.
          if (!toKing && (role === 'pawn' || PIECE_VALUE[target] <= PIECE_VALUE[role] || PIECE_VALUE[target] <= PIECE_VALUE[slider.role])) continue;
          out.marks.push({ square: makeSquare(pinned), tone: toKing ? 'bad' : 'warn' });
          out.arrows.push({ from: makeSquare(from), to: makeSquare(behind) });
          said.push(`${LETTER[role]}${makeSquare(pinned)} is pinned to the ${NAME[target]}`);
        }
      }
    }
  }
  out.text = said.length > 2 ? `${said.length} pins` : said.join(', ') || 'No pins';
  return out;
}

function pawns(board: Board): Highlights {
  const tone = new Map<Square, 'warn' | 'good'>();
  for (const color of ['white', 'black'] as const) {
    const p = pawnStructure(board, color);
    for (const sq of [...p.isolated, ...p.doubled]) tone.set(sq, 'warn');
    for (const sq of p.passed) tone.set(sq, 'good');
  }
  const marks = [...tone].map(([sq, t]) => ({ square: makeSquare(sq), tone: t }));
  const has = (t: string) => marks.some((m) => m.tone === t);
  return { marks, arrows: [], text: [has('good') && 'Green is passed', has('warn') && 'yellow is isolated or doubled'].filter(Boolean).join(', ').replace(/^y/, 'Y') || 'No passed or weak pawns' };
}
