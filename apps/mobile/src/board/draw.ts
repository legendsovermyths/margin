// Canvas drawing for the board layers. All functions are worklets: static layers are recorded once
// on the JS thread, dynamic ones (pieces, selection, drag, drawing in progress) on the UI thread.
import { ClipOp, FilterMode, MipmapMode, PaintStyle, Skia, StrokeCap, StrokeJoin, TileMode, FillType, type SkCanvas, type SkFont, type SkImage } from '@shopify/react-native-skia';
import { FILES, squareCenter, squareOrigin } from './geometry';
import { shapeGeometry, shapeOpacity } from './shapes';

/** A shape resolved to squares and brush values, ready for drawing on either thread. */
export interface DrawableShape {
  orig: number;
  /** -1 for a circle. */
  dest: number;
  color: string;
  opacity: number;
  lineWidth: number;
  shorten: boolean;
  knightL: boolean;
}

export interface BoardLook {
  light: string;
  dark: string;
  highlight: string;
  check: string;
  coord: string;
}

const SELECTED = 'rgba(21, 22, 26, 0.18)';
const DOT = 'rgba(21, 22, 26, 0.28)';
const CAPTURE = 'rgba(21, 22, 26, 0.3)';
const HOVER = 'rgba(21, 22, 26, 0.14)';
/** chessground draws the dragged piece's origin as a faint ghost. */
export const GHOST_OPACITY = 0.3;

function fill(color: string) {
  'worklet';
  const p = Skia.Paint();
  p.setAntiAlias(true);
  p.setColor(Skia.Color(color));
  return p;
}

export function drawBoard(
  canvas: SkCanvas,
  size: number,
  white: boolean,
  look: BoardLook,
  lastMove: number[],
  checkSq: number,
  font: SkFont | null,
  coordinates: boolean,
) {
  'worklet';
  const s = size / 8;
  canvas.drawRect(Skia.XYWHRect(0, 0, size, size), fill(look.light));
  const dark = fill(look.dark);
  dark.setAntiAlias(false);
  for (let sq = 0; sq < 64; sq++) {
    if (((sq & 7) + (sq >> 3)) % 2 !== 0) continue; // a1 is dark
    const o = squareOrigin(sq, white, s);
    canvas.drawRect(Skia.XYWHRect(o.x, o.y, s, s), dark);
  }
  const hl = fill(look.highlight);
  hl.setAntiAlias(false);
  for (const sq of lastMove) {
    const o = squareOrigin(sq, white, s);
    canvas.drawRect(Skia.XYWHRect(o.x, o.y, s, s), hl);
  }
  if (checkSq >= 0) {
    // board.css: radial-gradient(circle, check 0%, rgb(194 86 79 / 0.25) 45%, transparent 70%),
    // where 100% is the distance to the square's corner.
    const c = squareCenter(checkSq, white, s);
    const o = squareOrigin(checkSq, white, s);
    const r = (s * Math.SQRT2) / 2;
    const paint = Skia.Paint();
    paint.setShader(
      Skia.Shader.MakeRadialGradient(
        Skia.Point(c.x, c.y),
        r * 0.7,
        [Skia.Color(look.check), Skia.Color('rgba(194, 86, 79, 0.25)'), Skia.Color('rgba(194, 86, 79, 0)')],
        [0, 0.45 / 0.7, 1],
        TileMode.Clamp,
      ),
    );
    canvas.drawRect(Skia.XYWHRect(o.x, o.y, s, s), paint);
  }
  if (coordinates && font) {
    const paint = fill(look.coord);
    const fs = font.getSize();
    // Files along the bottom edge (left of each square), ranks down the right edge (top of each square).
    for (let i = 0; i < 8; i++) {
      const file = FILES[white ? i : 7 - i];
      canvas.drawText(file, i * s + Math.max(2, s * 0.05), size - Math.max(2, s * 0.05), paint, font);
      const rank = String(white ? 8 - i : i + 1);
      const w = font.measureText(rank).width;
      canvas.drawText(rank, size - w - Math.max(2, s * 0.05), i * s + fs * 0.85 + Math.max(2, s * 0.04), paint, font);
    }
  }
}

/** Selected square, legal destinations and the drag target, all under the pieces. */
export function drawUnderlay(
  canvas: SkCanvas,
  size: number,
  white: boolean,
  selected: number,
  dests: number[] | undefined,
  placement: (string | null)[],
  hover: number,
) {
  'worklet';
  const s = size / 8;
  if (selected >= 0) {
    const o = squareOrigin(selected, white, s);
    const p = fill(SELECTED);
    p.setAntiAlias(false);
    canvas.drawRect(Skia.XYWHRect(o.x, o.y, s, s), p);
  }
  if (hover >= 0) {
    const o = squareOrigin(hover, white, s);
    const p = fill(HOVER);
    p.setAntiAlias(false);
    canvas.drawRect(Skia.XYWHRect(o.x, o.y, s, s), p);
  }
  if (!dests) return;
  const dot = fill(DOT);
  const ring = fill(CAPTURE);
  const corner = (s * Math.SQRT2) / 2;
  for (let i = 0; i < dests.length; i++) {
    const sq = dests[i];
    const c = squareCenter(sq, white, s);
    if (placement[sq]) {
      // board.css: radial-gradient(transparent 79%, shade 80%) — the square outside a large circle.
      const o = squareOrigin(sq, white, s);
      const path = Skia.PathBuilder.Make()
        .addRect(Skia.XYWHRect(o.x, o.y, s, s))
        .addCircle(c.x, c.y, corner * 0.8)
        .setFillType(FillType.EvenOdd)
        .detach();
      canvas.save();
      canvas.clipRect(Skia.XYWHRect(o.x, o.y, s, s), ClipOp.Intersect, true);
      canvas.drawPath(path, ring);
      canvas.restore();
    } else {
      canvas.drawCircle(c.x, c.y, corner * 0.195, dot);
    }
  }
}

export function drawShape(canvas: SkCanvas, shape: DrawableShape, size: number, white: boolean, current: boolean) {
  'worklet';
  const s = size / 8;
  const g = shapeGeometry(shape.orig, shape.dest, white, s, shape.lineWidth, current, shape.shorten, shape.knightL);
  const layer = Skia.Paint();
  layer.setAlphaf(shapeOpacity(shape.opacity, current));
  canvas.saveLayer(layer);
  const stroke = Skia.Paint();
  stroke.setAntiAlias(true);
  stroke.setColor(Skia.Color(shape.color));
  stroke.setStyle(PaintStyle.Stroke);
  stroke.setStrokeWidth(g.width);
  if (g.kind === 'circle') {
    canvas.drawCircle(g.cx, g.cy, g.r, stroke);
  } else {
    stroke.setStrokeCap(StrokeCap.Round);
    stroke.setStrokeJoin(StrokeJoin.Round);
    const line = Skia.PathBuilder.Make().moveTo(g.line[0], g.line[1]);
    for (let i = 2; i < g.line.length; i += 2) line.lineTo(g.line[i], g.line[i + 1]);
    canvas.drawPath(line.detach(), stroke);
    const head = Skia.PathBuilder.Make()
      .moveTo(g.head[0], g.head[1])
      .lineTo(g.head[2], g.head[3])
      .lineTo(g.head[4], g.head[5])
      .close()
      .detach();
    canvas.drawPath(head, fill(shape.color));
  }
  canvas.restore();
}

export function drawPiece(canvas: SkCanvas, image: SkImage, cell: number, index: number, x: number, y: number, edge: number, opacity: number) {
  'worklet';
  if (index < 0 || opacity <= 0) return;
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  if (opacity < 1) paint.setAlphaf(opacity);
  canvas.drawImageRectOptions(
    image,
    Skia.XYWHRect(index * cell, 0, cell, cell),
    Skia.XYWHRect(x, y, edge, edge),
    FilterMode.Linear,
    MipmapMode.None,
    paint,
  );
}
