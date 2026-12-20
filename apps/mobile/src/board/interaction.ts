// Touch state machine for the board. Pure worklet functions: the Board keeps `Ui` in a shared
// value and calls these from gesture callbacks on the UI thread; Jest calls them directly.
import { pointToSquare } from './geometry';

export const MODE_IDLE = 0;
/** Finger down on a selectable piece; becomes a drag once it moves past the slop. */
export const MODE_PRESS_PIECE = 1;
export const MODE_DRAG = 2;
/** Finger down anywhere else; a tap there moves the selected piece, deselects, or clears drawings. */
export const MODE_PRESS_OTHER = 3;
/** Drawing an arrow or circle (pencil, or after a long press). */
export const MODE_DRAW = 4;
/** Finger moved but nothing to do until it lifts. */
export const MODE_IGNORE = 5;

/** Movement in points before a press becomes a drag (and the long press is abandoned). */
export const SLOP = 6;
export const LONG_PRESS_MS = 300;

export interface Ui {
  mode: number;
  downSq: number;
  downX: number;
  downY: number;
  x: number;
  y: number;
  /** Selected square, valid while `selGen` matches the position generation. */
  selected: number;
  selGen: number;
  /** Selection before this touch, restored when a long press turns it into a drawing. */
  prevSelected: number;
  /** Square under the finger while dragging. */
  hover: number;
  drawOrig: number;
  drawDest: number;
  drawBrush: string;
  /** Increments per touch so a stale long-press timer can tell it is stale. */
  touch: number;
  /** A legal drop shown at its destination until the parent re-renders. */
  dropFrom: number;
  dropTo: number;
  dropRender: number;
}

export interface Ctx {
  /** Piece codes by square (a1 = 0), as in fen.ts. */
  placement: (string | null)[];
  white: boolean;
  size: number;
  /** 0: no moves, 1: white, 2: black, 3: both. */
  movable: number;
  /** Legal destinations per origin square. */
  dests: number[][];
  drawing: boolean;
  pencil: boolean;
  pencilBrush: string;
  /** Position generation; increments when the placement changes. */
  gen: number;
  /** Increments on every Board render. */
  renderId: number;
  /** The board keeps its own drawings (no `onUserShapes`). */
  uncontrolled: boolean;
}

export type Effect =
  | { kind: 'none' }
  | { kind: 'move'; from: number; to: number; dragged: boolean }
  | { kind: 'shape'; orig: number; dest: number; brush: string }
  | { kind: 'clear' };

export function initialUi(): Ui {
  'worklet';
  return {
    mode: MODE_IDLE,
    downSq: -1,
    downX: 0,
    downY: 0,
    x: 0,
    y: 0,
    selected: -1,
    selGen: -1,
    prevSelected: -1,
    hover: -1,
    drawOrig: -1,
    drawDest: -1,
    drawBrush: 'green',
    touch: 0,
    dropFrom: -1,
    dropTo: -1,
    dropRender: -1,
  };
}

export function canSelect(ctx: Ctx, sq: number): boolean {
  'worklet';
  if (sq < 0 || ctx.movable === 0) return false;
  const code = ctx.placement[sq];
  if (!code) return false;
  const isWhite = code.charCodeAt(0) === 119; // 'w'
  return ctx.movable === 3 || (ctx.movable === 1 && isWhite) || (ctx.movable === 2 && !isWhite);
}

export function isDest(ctx: Ctx, from: number, to: number): boolean {
  'worklet';
  if (from < 0 || to < 0) return false;
  const d = ctx.dests[from];
  if (!d) return false;
  for (let i = 0; i < d.length; i++) if (d[i] === to) return true;
  return false;
}

/** The selection as of this position, or -1. */
export function currentSelection(ui: Ui, ctx: Ctx): number {
  'worklet';
  return ui.selGen === ctx.gen ? ui.selected : -1;
}

export function touchDown(prev: Ui, ctx: Ctx, x: number, y: number): Ui {
  'worklet';
  const sq = pointToSquare(x, y, ctx.white, ctx.size);
  const selected = currentSelection(prev, ctx);
  const ui: Ui = {
    ...prev,
    downSq: sq,
    downX: x,
    downY: y,
    x,
    y,
    hover: -1,
    drawOrig: -1,
    drawDest: -1,
    touch: prev.touch + 1,
    prevSelected: selected,
    selected,
    selGen: ctx.gen,
  };
  if (sq < 0) return { ...ui, mode: MODE_IGNORE };
  if (ctx.drawing && ctx.pencil) {
    return { ...ui, mode: MODE_DRAW, drawOrig: sq, drawDest: -1, drawBrush: ctx.pencilBrush };
  }
  if (canSelect(ctx, sq) && !isDest(ctx, selected, sq)) {
    // Select at once so the legal dots show while the finger is still down (chessground).
    return { ...ui, mode: MODE_PRESS_PIECE, selected: sq };
  }
  return { ...ui, mode: MODE_PRESS_OTHER };
}

export function touchMove(prev: Ui, ctx: Ctx, x: number, y: number): Ui {
  'worklet';
  const far = Math.hypot(x - prev.downX, y - prev.downY) > SLOP;
  switch (prev.mode) {
    case MODE_PRESS_PIECE:
      if (!far) return { ...prev, x, y };
      return { ...prev, mode: MODE_DRAG, x, y, hover: pointToSquare(x, y, ctx.white, ctx.size) };
    case MODE_DRAG:
      return { ...prev, x, y, hover: pointToSquare(x, y, ctx.white, ctx.size) };
    case MODE_DRAW: {
      const sq = pointToSquare(x, y, ctx.white, ctx.size);
      return { ...prev, x, y, drawDest: sq === prev.drawOrig ? -1 : sq };
    }
    case MODE_PRESS_OTHER:
      return far ? { ...prev, mode: MODE_IGNORE, x, y } : { ...prev, x, y };
    default:
      return { ...prev, x, y };
  }
}

/** The long-press timer fired for touch number `touch`. Returns null when nothing changes. */
export function longPress(prev: Ui, ctx: Ctx, touch: number): Ui | null {
  'worklet';
  if (touch !== prev.touch || !ctx.drawing || ctx.pencil) return null;
  if (prev.mode !== MODE_PRESS_PIECE && prev.mode !== MODE_PRESS_OTHER) return null;
  if (prev.downSq < 0) return null;
  return { ...prev, mode: MODE_DRAW, selected: prev.prevSelected, drawOrig: prev.downSq, drawDest: -1, drawBrush: 'green' };
}

export function touchUp(prev: Ui, ctx: Ctx): { ui: Ui; effect: Effect } {
  'worklet';
  const none: Effect = { kind: 'none' };
  const idle: Ui = { ...prev, mode: MODE_IDLE, hover: -1, drawOrig: -1, drawDest: -1 };
  const selected = currentSelection(prev, ctx);
  switch (prev.mode) {
    case MODE_DRAW:
      return { ui: idle, effect: { kind: 'shape', orig: prev.drawOrig, dest: prev.drawDest, brush: prev.drawBrush } };
    case MODE_DRAG: {
      const from = prev.downSq;
      const to = prev.hover;
      if (isDest(ctx, from, to)) {
        return {
          ui: { ...idle, selected: -1, dropFrom: from, dropTo: to, dropRender: ctx.renderId },
          effect: { kind: 'move', from, to, dragged: true },
        };
      }
      // Dropped back on its square: stays selected for a tap move. Anywhere else: snaps back.
      return { ui: { ...idle, selected: to === from ? from : -1 }, effect: none };
    }
    case MODE_PRESS_PIECE:
      // Tapping the piece that was already selected unselects it.
      return { ui: { ...idle, selected: prev.prevSelected === prev.downSq ? -1 : prev.downSq }, effect: none };
    case MODE_PRESS_OTHER:
      if (isDest(ctx, selected, prev.downSq)) {
        return { ui: { ...idle, selected: -1 }, effect: { kind: 'move', from: selected, to: prev.downSq, dragged: false } };
      }
      if (selected >= 0) return { ui: { ...idle, selected: -1 }, effect: none };
      // A plain tap on an empty square clears the board's own drawings.
      return { ui: idle, effect: ctx.uncontrolled && ctx.drawing && !ctx.placement[prev.downSq] ? { kind: 'clear' } : none };
    default:
      return { ui: idle, effect: none };
  }
}

export function touchCancel(prev: Ui, ctx: Ctx): Ui {
  'worklet';
  const selected = currentSelection(prev, ctx);
  return { ...prev, mode: MODE_IDLE, hover: -1, drawOrig: -1, drawDest: -1, selected: prev.mode === MODE_DRAG ? -1 : selected };
}
