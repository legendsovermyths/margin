import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture, type PanGestureConfig, type TapGestureConfig } from 'react-native-gesture-handler';
import { formatEval } from '@margin/core/maths/winprob';
import { formatClock, moveLabel } from '@margin/app/lib/format';
import { Choice } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { CLASS_COLOR, MARGIN_CLASSES } from './glyphs';
import { indexAt, monotonePath, seriesPaths, steppedPaths, type Pt } from './graphPaths';
import type { ReviewData } from './useReviewData';

export type GraphMode = 'eval' | 'clock' | 'material';

const FULL_H = 128;
const LABELS_H = 18;
const EVAL_WHITE = '#d9d4c7';
const EVAL_BLACK = '#2a2c31';
const CLOCK_WHITE = '#d9d4c7';
const CLOCK_BLACK = '#8a8780';
const GRID = 'rgba(231,229,223,0.06)';

/**
 * The desktop's graph: White's winning chances (or clocks, or material) over
 * the game, error markers, phase dividers and the cursor. Drag across it to
 * scrub through the game; tap to jump. `strip` is the thin version under the
 * board: winning chances only, no labels.
 */
export function EvalGraph({
  data,
  cursor,
  onJump,
  onPick,
  strip,
  height = FULL_H,
}: {
  data: ReviewData;
  cursor: number;
  /** Follows a drag across the graph. */
  onJump(i: number): void;
  /** A tap, or where a drag ended; `onJump` when not given. */
  onPick?(i: number): void;
  /** Height of the thin strip version. */
  strip?: number;
  /** Height of the full graph's plot, labels included. */
  height?: number;
}) {
  const [W, setW] = useState(0);
  const [chosen, setMode] = useState<GraphMode>('eval');
  const mode = strip ? 'eval' : chosen;
  const [scrub, setScrub] = useState<number>();
  const H = strip ?? height;
  const PAD_TOP = strip ? 0 : LABELS_H;
  const N = data.plies.length;
  const plotH = H - PAD_TOP;
  const x = (i: number) => (N === 0 ? 0 : (i / N) * W);
  const yWin = (w: number) => PAD_TOP + plotH - (w / 100) * plotH;

  const evalPaths = useMemo(
    () => seriesPaths(data.winsWhite, (i) => (N ? (i / N) * W : 0), (w) => PAD_TOP + plotH - (w / 100) * plotH, PAD_TOP + plotH),
    [data.winsWhite, W, N, plotH, PAD_TOP],
  );

  const clockPaths = useMemo(() => {
    if (mode !== 'clock' || !data.time?.hasClocks) return null;
    const base = data.game.timeControl.baseSec * 1000;
    const after = data.time.clockAfterMs;
    const max = Math.max(base, ...after.filter((c): c is number => c !== undefined), 1);
    const y = (ms: number) => PAD_TOP + plotH - (ms / max) * plotH;
    const px = (i: number) => (N ? (i / N) * W : 0);
    const series = (c: 'w' | 'b') => {
      const pts: Pt[] = base ? [[px(0), y(base)]] : [];
      data.plies.forEach((p, i) => {
        if (p.color === c && after[i] !== undefined) pts.push([px(i + 1), y(after[i]!)]);
      });
      return monotonePath(pts);
    };
    return { w: series('w'), b: series('b') };
  }, [mode, data.time, data.plies, data.game.timeControl.baseSec, W, N, plotH, PAD_TOP]);

  const materialPaths = useMemo(() => {
    if (mode !== 'material' || !data.material) return null;
    const bal = data.material.series.map((p) => p.balance);
    const m = Math.max(5, ...bal.map((b) => Math.abs(b)));
    const mid = PAD_TOP + plotH / 2;
    return steppedPaths(bal, (i) => (N ? (i / N) * W : 0), (b) => mid - (b / m) * (plotH / 2 - 4), mid);
  }, [mode, data.material, W, N, plotH, PAD_TOP]);

  const markers = useMemo(() => {
    if (!data.classify) return [];
    return data.classify.moves.map((m, i) => ({ i: i + 1, cls: m.cls, w: data.winsWhite[i + 1] })).filter((m) => MARGIN_CLASSES.has(m.cls) && m.w !== undefined);
  }, [data.classify, data.winsWhite]);

  const phaseMarks: [number, string][] = [[0, 'Opening']];
  if (data.phase?.middlegameStart !== undefined && data.phase.middlegameStart !== data.phase.endgameStart) phaseMarks.push([data.phase.middlegameStart, 'Middlegame']);
  if (data.phase?.endgameStart !== undefined) phaseMarks.push([data.phase.endgameStart, 'Endgame']);

  const label = (i: number) => {
    const p = data.plies[i - 1];
    const head = p ? `${moveLabel(p.moveNumber, p.color)} ${p.san}` : 'Start';
    if (mode === 'clock') return p ? `${head}  ${formatClock(data.time?.clockAfterMs[i - 1])}` : head;
    if (mode === 'material') {
      const b = data.material?.series[i]?.balance;
      return `${head}  ${b === undefined ? '' : b === 0 ? 'Even' : `${b > 0 ? '+' : '−'}${Math.abs(b)}`}`;
    }
    const ev = data.evals[i];
    return `${head}  ${ev ? formatEval(ev.lines[0]) : ''}`;
  };

  const lastScrub = useRef<number>(undefined);
  const move = (px: number) => {
    const i = indexAt(px, W, N);
    setScrub(i);
    lastScrub.current = i;
    if (i !== cursor) onJump(i);
  };
  const end = () => {
    setScrub(undefined);
    if (onPick && lastScrub.current !== undefined) onPick(lastScrub.current);
    lastScrub.current = undefined;
  };
  const pick = (px: number) => (onPick ?? onJump)(indexAt(px, W, N));
  // Stable gesture configs that call the latest handlers, so scrubbing doesn't reconfigure the native recognisers.
  const latest = useRef({ move, end, tap: pick });
  latest.current = { move, end, tap: pick };
  const pan = usePanGesture(
    useMemo<PanGestureConfig>(
      () => ({
        runOnJS: true,
        activeOffsetX: [-6, 6],
        failOffsetY: [-12, 12],
        onActivate: (e) => latest.current.move(e.x),
        onUpdate: (e) => latest.current.move(e.x),
        onFinalize: () => latest.current.end(),
      }),
      [],
    ),
  );
  const tap = useTapGesture(useMemo<TapGestureConfig>(() => ({ runOnJS: true, onActivate: (e) => latest.current.tap(e.x) }), []));
  const gesture = useCompetingGestures(pan, tap);

  const shown = scrub ?? cursor;
  const cursorWin = data.winsWhite[cursor];
  const dot = strip ? 2.5 : 3.5;

  return (
    <View style={s.graph}>
      {!strip && (
        <View style={s.head}>
          <Choice
            label="Graph"
            value={mode}
            onChange={setMode}
            items={[
              { id: 'eval', label: 'Evaluation' },
              { id: 'clock', label: 'Clock' },
              { id: 'material', label: 'Material' },
            ]}
          />
          <Text style={[s.readout, scrub !== undefined && s.readoutOn]} numberOfLines={1}>
            {label(shown)}
          </Text>
        </View>
      )}
      <GestureDetector gesture={gesture}>
        <View
          style={{ height: H }}
          onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}
          accessibilityLabel="Evaluation over the game"
          accessibilityValue={{ text: label(cursor) }}
          accessibilityRole="adjustable"
          testID={strip ? 'eval-strip' : 'eval-graph'}
        >
          {W > 0 && (
            <Svg width={W} height={H}>
              <Rect x={0} y={PAD_TOP} width={W} height={plotH} fill={mode === 'eval' ? EVAL_BLACK : 'transparent'} />
              {mode === 'eval' && (
                <>
                  <Path d={evalPaths.area} fill={EVAL_WHITE} />
                  <Line x1={0} x2={W} y1={yWin(50)} y2={yWin(50)} stroke={color.accent} strokeOpacity={0.35} strokeWidth={1} />
                </>
              )}
              {mode !== 'eval' && (
                <>
                  {[0.25, 0.5, 0.75].map((f) => (
                    <Line key={f} x1={0} x2={W} y1={PAD_TOP + plotH * f} y2={PAD_TOP + plotH * f} stroke={GRID} />
                  ))}
                  <Line x1={0} x2={W} y1={PAD_TOP + plotH} y2={PAD_TOP + plotH} stroke={color.ruleStrong} />
                </>
              )}
              {phaseMarks.map(([i, name]) => (
                <G key={name}>
                  {i > 0 && <Line x1={x(i)} x2={x(i)} y1={PAD_TOP} y2={H} stroke={color.text3} strokeOpacity={0.5} strokeDasharray="2 3" />}
                  {/* Near the right edge the label sits left of its divider. */}
                  {!strip && (
                    <SvgText
                      x={i > 0 && x(i) + 5 + name.length * 5.6 > W ? x(i) - 5 : x(i) + (i > 0 ? 5 : 0)}
                      textAnchor={i > 0 && x(i) + 5 + name.length * 5.6 > W ? 'end' : 'start'}
                      y={12}
                      fill={color.text3}
                      fontSize={10}
                      fontFamily={font.sans}
                    >
                      {name}
                    </SvgText>
                  )}
                </G>
              ))}
              {clockPaths && (
                <>
                  <Path d={clockPaths.w} fill="none" stroke={CLOCK_WHITE} strokeWidth={1.5} />
                  <Path d={clockPaths.b} fill="none" stroke={CLOCK_BLACK} strokeWidth={1.5} strokeDasharray="4 3" />
                </>
              )}
              {mode === 'clock' && !clockPaths && (
                <SvgText x={W / 2} y={PAD_TOP + plotH / 2} textAnchor="middle" fill={color.text3} fontSize={11} fontFamily={font.sans}>
                  No clock data in this game
                </SvgText>
              )}
              {materialPaths && (
                <>
                  <Line x1={0} x2={W} y1={PAD_TOP + plotH / 2} y2={PAD_TOP + plotH / 2} stroke={color.ruleStrong} />
                  <Path d={materialPaths.area} fill={color.text} fillOpacity={0.08} />
                  <Path d={materialPaths.line} fill="none" stroke={color.text2} strokeWidth={1.5} />
                </>
              )}
              {mode === 'eval' && markers.map((m) => <Circle key={m.i} cx={x(m.i)} cy={yWin(m.w!)} r={dot} fill={CLASS_COLOR[m.cls]} stroke={color.bg} strokeWidth={strip ? 1 : 1.5} />)}
              {scrub !== undefined && scrub !== cursor && <Line x1={x(scrub)} x2={x(scrub)} y1={PAD_TOP} y2={H} stroke={color.text2} strokeOpacity={0.6} />}
              <Line x1={x(cursor)} x2={x(cursor)} y1={PAD_TOP} y2={H} stroke={color.accent} strokeWidth={1.5} />
              {mode === 'eval' && cursorWin !== undefined && <Circle cx={x(cursor)} cy={yWin(cursorWin)} r={dot + 0.5} fill={color.accent} stroke={color.bg} strokeWidth={strip ? 1 : 1.5} />}
            </Svg>
          )}
        </View>
      </GestureDetector>
      {mode === 'clock' && clockPaths && (
        <View style={s.legend}>
          <View style={s.legendItem}>
            <View style={[s.legendLine, { backgroundColor: CLOCK_WHITE }]} />
            <Text style={s.legendText}>White</Text>
          </View>
          <View style={s.legendItem}>
            <View style={[s.legendLine, { backgroundColor: CLOCK_BLACK }]} />
            <Text style={s.legendText}>Black</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  graph: { gap: space(2) },
  head: { gap: space(2) },
  readout: { fontFamily: font.mono, fontSize: 12, color: color.text3, fontVariant: ['tabular-nums'] },
  readoutOn: { color: color.text },
  legend: { flexDirection: 'row', gap: space(4) },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  legendLine: { width: 16, height: 2 },
  legendText: { fontFamily: font.sans, fontSize: 12, color: color.text3 },
});
