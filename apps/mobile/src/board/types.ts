import type { PieceSetId } from './pieces';

export type { PieceSetId };
export type { PieceCode } from './pieces/types';

type File = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
type Rank = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
export type Key = `${File}${Rank}`;
export type Color = 'white' | 'black';

export type UserBrush = 'green' | 'red' | 'blue' | 'yellow';
export type Brush = UserBrush | 'better' | 'threat' | 'explorer';

/** An arrow from `orig` to `dest`, or a circle on `orig` when `dest` is missing. */
export interface Shape {
  orig: Key;
  dest?: Key;
  brush: Brush;
}

export interface BoardTheme {
  light: string;
  dark: string;
  highlight: string;
  check: string;
  coord: string;
}

export interface Movable {
  color: Color | 'both';
  dests: Map<Key, Key[]>;
  onMove(orig: Key, dest: Key): void;
}

export interface BoardProps {
  fen: string;
  orientation: Color;
  lastMove?: [Key, Key];
  /** Highlights the king of the side to move. */
  check?: boolean;
  /** Automatic shapes from the app: best move, idea arrows. Knight moves are drawn as L-shaped arrows. */
  shapes?: Shape[];
  /** When set, pieces of `color` can be played to their `dests`. */
  movable?: Movable;
  /**
   * Shapes the user drew, when the parent keeps them. Without `onUserShapes` the board keeps its
   * own drawings (seeded from `userShapes`) and clears them whenever `fen` changes.
   */
  userShapes?: Shape[];
  onUserShapes?(shapes: Shape[]): void;
  /** A square was tapped without playing a move. */
  onTap?(square: Key): void;
  /** Arrows and circles by long-press (or pencil); on by default. */
  drawing?: boolean;
  /** Pencil mode: drag draws an arrow and tap draws a circle in `pencilBrush`; pieces don't move. */
  pencil?: boolean;
  pencilBrush?: UserBrush;
  coordinates?: boolean;
  theme: BoardTheme;
  pieceSet?: PieceSetId;
  /** Board edge in points. */
  size: number;
  /** Piece animation on position changes, in ms; 0 turns it off. Default 240. */
  animationDuration?: number;
}
