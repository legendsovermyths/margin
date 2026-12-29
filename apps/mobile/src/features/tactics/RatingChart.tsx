import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { color, font } from '../../design/tokens';

type Pt = [number, number];

const sign = (x: number) => (x < 0 ? -1 : 1);

/** A monotone cubic through the points (d3's curveMonotoneX), as an SVG path. */
export function monotonePath(pts: readonly Pt[]): string {
  const n = pts.length;
  if (!n) return '';
  if (n < 3) return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join('');
  const m = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const [x0, y0] = pts[i - 1]!;
    const [x1, y1] = pts[i]!;
    const [x2, y2] = pts[i + 1]!;
    const h0 = x1 - x0;
    const h1 = x2 - x1;
    const s0 = h0 ? (y1 - y0) / h0 : 0;
    const s1 = h1 ? (y2 - y1) / h1 : 0;
    const p = h0 + h1 ? (s0 * h1 + s1 * h0) / (h0 + h1) : 0;
    m[i] = (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
  }
  const end = (a: Pt, b: Pt, t: number) => {
    const h = b[0] - a[0];
    return h ? (3 * (b[1] - a[1])) / h / 2 - t / 2 : t;
  };
  m[0] = end(pts[0]!, pts[1]!, m[1]!);
  m[n - 1] = end(pts[n - 2]!, pts[n - 1]!, m[n - 2]!);
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[i + 1]!;
    const dx = (x1 - x0) / 3;
    d += `C${x0 + dx},${y0 + dx * m[i]!},${x1 - dx},${y1 - dx * m[i + 1]!},${x1},${y1}`;
  }
  return d;
}

/** A figure over time (puzzle rating, your accuracy): a smooth line on a muted grid, the latest point in the accent. */
export function RatingChart({ points, label = 'Puzzle rating over time', step = 50, min, max, marks = [] }: { points: { at: number; rating: number }[]; label?: string; step?: number; min?: number; max?: number; /** Points worth pointing out, by index. */ marks?: readonly number[] }) {
  const [W, setW] = useState(0);
  const H = 160;
  const pad = 8;
  const rs = points.map((p) => p.rating);
  const lo = Math.max(min ?? -Infinity, Math.floor((Math.min(...rs) - step * 0.4) / step) * step);
  const hi = Math.min(max ?? Infinity, Math.ceil((Math.max(...rs) + step * 0.4) / step) * step);
  const x = (i: number) => (points.length === 1 ? 0 : (i / (points.length - 1)) * (W - 6));
  const y = (r: number) => pad + (H - 2 * pad) * (1 - (r - lo) / (hi - lo || 1));
  const pts = points.map((p, i) => [x(i), y(p.rating)] as Pt);
  const d = monotonePath(pts);
  const last = pts[pts.length - 1]!;
  const fill = `${d}L${last[0]},${H}L${pts[0]![0]},${H}Z`;
  const ticks = [lo, Math.round((lo + hi) / 2), hi];
  return (
    <View style={s.chart} onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))} accessibilityLabel={label}>
      {W > 0 && (
        <Svg width={W} height={H}>
          {ticks.map((t) => (
            <Line key={`l${t}`} x1={0} x2={W} y1={y(t)} y2={y(t)} stroke={color.rule} strokeWidth={1} />
          ))}
          {ticks.map((t) => (
            <SvgText key={`t${t}`} x={4} y={y(t) - 4 < 12 ? y(t) + 13 : y(t) - 4} fill={color.text3} fontSize={11} fontFamily={font.mono}>
              {t}
            </SvgText>
          ))}
          <Path d={fill} fill={color.text} fillOpacity={0.05} />
          <Path d={d} fill="none" stroke={color.text2} strokeWidth={1.5} />
          {marks.map((i) => pts[i] && <Circle key={`m${i}`} cx={pts[i][0]} cy={pts[i][1]} r={3.5} fill={color.bg} stroke={color.text} strokeWidth={1.5} />)}
          <Circle cx={last[0]} cy={last[1]} r={4} fill={color.accent} stroke={color.bg} strokeWidth={1.5} />
        </Svg>
      )}
    </View>
  );
}

const s = StyleSheet.create({ chart: { height: 160 } });
