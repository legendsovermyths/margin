/**
 * The board frame every board screen shares (Review, Puzzles, Board):
 *
 *   header 44 · strip 32 · board · strip 32 · dock (the screen's own content, then its action bar)
 *
 * On its side, the board has the full height and the header moves to the top of the dock beside it.
 *
 * The board's size and place come from the screen alone, never from a screen's
 * content, so the board is identical on all three screens and doesn't move
 * when you switch between them. It's computed as if a tab bar were showing,
 * so a screen opened over the tabs (Review) gets the same board and a taller
 * dock. A thin margin to the board's left holds the evaluation (or a plain
 * rule): that's the app's signature.
 */

export const FRAME = {
  header: 44,
  strip: 32,
  /** The margin left of the board: its width and the gap to the board. */
  marginWidth: 6,
  marginGap: 3,
  actionBar: 56,
  /** iOS tab bar above the home indicator. */
  tabBar: 49,
  /** The least the dock keeps under the board on a phone, action bar included. */
  minDock: 160,
  /** On an iPad the action bar sits beside the text, so the dock needs little height and the board gets the full width. */
  minDockWide: 64,
  wideActions: 352,
  /** The least width the dock keeps beside the board. */
  minSide: 340,
  minBoard: 256,
} as const;

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface FrameInput {
  width: number;
  height: number;
  insets: Insets;
}

export interface Frame {
  /** Board above the dock (phones), or the dock beside the board (landscape, iPad). */
  mode: 'stack' | 'side';
  /** Board edge in points: whole-point squares, a multiple of 8. */
  board: number;
  /** x of the margin's left edge. */
  marginX: number;
  /** x of the board's left edge. */
  boardX: number;
  /** y of the header's top edge (under the status bar). */
  headerY: number;
  /** y of the board's top edge. */
  boardY: number;
  /** The action bar beside the dock's text instead of under it (an iPad held upright). */
  actionsBeside: boolean;
  /** x and width of the dock beside the board (side mode). */
  sideX: number;
  sideWidth: number;
}

/** Beside the board: the screen's edge to the margin, the board to the dock, the dock to the edge. */
const SIDE_EDGE = 8;
const SIDE_GAP = 24;
const SIDE_END = 16;
const TABLET = 700;

const floor8 = (n: number) => Math.floor(n / 8) * 8;

/** Wider than tall by this much (phone in landscape), or an iPad wide enough: the dock goes beside the board. */
export function isSide({ width, height }: Pick<FrameInput, 'width' | 'height'>): boolean {
  return width > height * 1.2 || (width >= 1000 && width > height);
}

export function frameLayout({ width, height, insets }: FrameInput): Frame {
  const left = insets.left;
  const usableW = width - insets.left - insets.right;
  const margin = FRAME.marginWidth + FRAME.marginGap;
  const headerY = insets.top;
  const boardY = headerY + FRAME.header + FRAME.strip;

  if (isSide({ width, height })) {
    // The header heads the dock's column, so the board gets the height down to the tab bar.
    const tall = height - insets.top - Math.max(insets.bottom, 8) - FRAME.tabBar - FRAME.strip * 2;
    // Never taller than the screen allows, even if that's under the usual minimum (a small phone on its side).
    // Otherwise as tall as the screen, as long as the dock keeps room for its text.
    const wide = usableW - SIDE_EDGE - margin - SIDE_GAP - SIDE_END - FRAME.minSide;
    const board = floor8(Math.min(tall, Math.max(FRAME.minBoard, wide)));
    const marginX = left + SIDE_EDGE;
    const boardX = marginX + margin;
    const sideX = boardX + board + SIDE_GAP;
    return { mode: 'side', board, marginX, boardX, headerY, boardY: headerY + FRAME.strip, actionsBeside: false, sideX, sideWidth: width - insets.right - sideX - SIDE_END };
  }

  const tablet = width >= TABLET;
  const byWidth = usableW - margin;
  const byHeight = height - insets.top - insets.bottom - FRAME.tabBar - FRAME.header - FRAME.strip * 2 - (tablet ? FRAME.minDockWide : FRAME.minDock);
  const board = Math.max(FRAME.minBoard, floor8(Math.min(byWidth, byHeight)));
  // Any points the 8-pt rounding leaves are shared either side, so margin and board sit centred.
  const marginX = left + Math.floor((usableW - margin - board) / 2);
  return { mode: 'stack', board, marginX, boardX: marginX + margin, headerY, boardY, actionsBeside: tablet, sideX: 0, sideWidth: width };
}
