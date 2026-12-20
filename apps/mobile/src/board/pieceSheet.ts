import { Skia, type SkImage, type SkRect } from '@shopify/react-native-skia';
import { PIECE_CODES } from './fen';
import { loadPieceSvgs, type PieceSetId } from './pieces';
import type { PieceCode } from './pieces/types';

/** All 12 pieces of a set rendered once, side by side, into one image (an Atlas texture). */
export interface PieceSheet {
  image: SkImage;
  /** Edge of one piece cell in pixels. */
  cell: number;
  /** Sprite rects in PIECE_CODES order. */
  rects: SkRect[];
}

/** Pieces are rasterised at this multiple of their on-board size so the lifted (scaled) piece stays sharp. */
export const SHEET_OVERSAMPLE = 1.5;
const MAX_ENTRIES = 6;
const cache = new Map<string, PieceSheet>();

export function sheetCellPx(squarePt: number, pixelRatio: number): number {
  return Math.min(512, Math.max(16, Math.ceil(squarePt * pixelRatio * SHEET_OVERSAMPLE)));
}

export function getPieceSheet(set: PieceSetId, cell: number): PieceSheet {
  const key = `${set}@${cell}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const svgs = loadPieceSvgs(set);
  const surface = Skia.Surface.Make(cell * PIECE_CODES.length, cell);
  if (!surface) throw new Error('Could not create a surface for the piece sheet');
  const canvas = surface.getCanvas();
  PIECE_CODES.forEach((code, i) => {
    const svg = Skia.SVG.MakeFromString(svgs[code]);
    if (!svg) return;
    canvas.save();
    canvas.translate(i * cell, 0);
    canvas.drawSvg(svg, cell, cell);
    canvas.restore();
  });
  surface.flush();
  const sheet: PieceSheet = {
    image: surface.makeImageSnapshot(),
    cell,
    rects: PIECE_CODES.map((_, i) => Skia.XYWHRect(i * cell, 0, cell, cell)),
  };
  cache.set(key, sheet);
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  return sheet;
}

export function pieceIndex(code: PieceCode): number {
  return PIECE_CODES.indexOf(code);
}
