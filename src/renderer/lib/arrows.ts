import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';

export const BEST_ARROW = { color: '#C2564F', opacity: 0.85 };

/**
 * An arrow for a move. Knight moves get an L-shaped arrow (long leg first);
 * everything else uses chessground's straight arrow with the given brush.
 * Custom SVGs are drawn in a 100-units-per-square space centred on `orig`.
 */
export function moveArrow(uci: string, orientation: 'white' | 'black', brush = 'best'): DrawShape {
  const orig = uci.slice(0, 2) as Key;
  const dest = uci.slice(2, 4) as Key;
  const df = dest.charCodeAt(0) - orig.charCodeAt(0);
  const dr = Number(dest[1]) - Number(orig[1]);
  const isKnight = (Math.abs(df) === 1 && Math.abs(dr) === 2) || (Math.abs(df) === 2 && Math.abs(dr) === 1);
  if (!isKnight) return { orig, dest, brush };

  const flip = orientation === 'white' ? 1 : -1;
  const sx = df * 100 * flip;
  const sy = -dr * 100 * flip;
  const [cx, cy] = Math.abs(df) === 2 ? [50 + sx, 50] : [50, 50 + sy];
  const ex = 50 + sx;
  const ey = 50 + sy;
  // Unit vector of the short leg, then the head: tip slightly before the centre.
  const len = Math.hypot(ex - cx, ey - cy);
  const ux = (ex - cx) / len;
  const uy = (ey - cy) / len;
  const tipX = ex - ux * 6;
  const tipY = ey - uy * 6;
  const baseX = tipX - ux * 26;
  const baseY = tipY - uy * 26;
  const w = 20;
  const head = `${tipX},${tipY} ${baseX - uy * w},${baseY + ux * w} ${baseX + uy * w},${baseY - ux * w}`;
  const html =
    `<g class="arrow-in" opacity="${BEST_ARROW.opacity}">` +
    `<polyline points="50,50 ${cx},${cy} ${baseX},${baseY}" fill="none" stroke="${BEST_ARROW.color}" stroke-width="15" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<polygon points="${head}" fill="${BEST_ARROW.color}"/></g>`;
  return { orig, customSvg: { html, center: 'orig' } };
}
