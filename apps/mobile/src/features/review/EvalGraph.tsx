import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture, type PanGestureConfig, type TapGestureConfig } from 'react-native-gesture-handler';
import type { MoveClass } from '@margin/core/types';
import { formatEval } from '@margin/core/maths/winprob';
import { moveLabel } from '@margin/app/lib/format';
import { color, font, space } from '../../design/tokens';
import { CLASS_COLOR, GRAPH_CLASSES } from './glyphs';
import { indexAt, monotonePath, seriesPaths, steppedPaths, type Pt } from './graphPaths';
import type { ReviewData } from './useReviewData';

/** White's share of the line: light below, dark above, as on the board's margin. */
const EVAL_LIGHT = '#D8D3C7';
const EVAL_DARK = '#2B2D33';
const MIDLINE = 'rgba(21,22,26,0.25)';
const GRID = 'rgba(231,229,223,0.06)';
const CLOCK_BLACK = '#8a8780';

/**
 * The game's evaluation line: White's winning chances over the game as an
 * area, error dots in their class colours, and the cursor. With `onJump`, a
 * drag across it scrubs through the game; a tap jumps (`onPick` when given).
 * `phases` draws the dividers between opening, middlegame and endgame.
 */
export function EvalLine({
  data,
  height,
  cursor,
  onJump,
  onPick,
  phases,
  testID,
}: {
  data: ReviewData;
  height: number;
  cursor?: number;
  onJump?(i: number): void;
  onPick?(i: number): void;
  phases?: boolean;
  testID?: string;
}) {
  const dots = useMemo(() => {
    if (!data.classify) return [];
    return data.classify.moves.map((m, i) => ({ i: i + 1, cls: m.cls, w: data.winsWhite[i + 1] })).filter((m) => GRAPH_CLASSES.has(m.cls) && m.w !== undefined);
  }, [data.classify, data.winsWhite]);
  const describe = (i: number) => {
    const p = i > 0 ? data.plies[i - 1] : undefined;
    const ev = data.evals[i];
    return `${p ? `${moveLabel(p.moveNumber, p.color)} ${p.san}` : 'Start'}${ev ? `, ${formatEval(ev.lines[0])}` : ''}`;
  };
  return (
    <WinLine
      wins={data.winsWhite}
      dots={dots}
      dividers={phases ? phaseStarts(data).filter((p) => p.ply > 0) : undefined}
      describe={describe}
      height={height}
      cursor={cursor}
      onJump={onJump}
      onPick={onPick}
      testID={testID}
    />
  );
}

/** White's winning chances, one value per position from the start; gaps where they aren't known yet. */
export function WinLine({
  wins,
  dots = [],
  dividers = [],
  describe,
  height,
  cursor,
  onJump,
  onPick,
  testID,
}: {
  wins: readonly (number | undefined)[];
  dots?: { i: number; cls: MoveClass; w?: number }[];
  dividers?: PhaseStart[];
  /** A position in words: "4. Ng5, +0.3". */
  describe(i: number): string;
  height: number;
  cursor?: number;
  onJump?(i: number): void;
  onPick?(i: number): void;
  testID?: string;
}) {
  const [W, setW] = useState(0);
  const [scrub, setScrub] = useState<number>();
  const N = wins.length - 1;
  const big = height >= 64;
  const x = (i: number) => (N === 0 ? 0 : (i / N) * W);
  // Keep a sliver of each colour at the extremes, so a won position still reads as an area.
  const y = (w: number) => height - (Math.max(2, Math.min(98, w)) / 100) * height;

  const area = useMemo(
    () => seriesPaths(wins, (i) => (N ? (i / N) * W : 0), (w) => height - (Math.max(2, Math.min(98, w)) / 100) * height, height).area,
    [wins, W, N, height],
  );
  const latest = useRef({ move: (_px: number) => {}, end: () => {}, tap: (_px: number) => {} });
  const lastScrub = useRef<number>(undefined);
  latest.current = {
    move: (px) => {
      if (!onJump) return;
      const i = indexAt(px, W, N);
      setScrub(i);
      lastScrub.current = i;
      if (i !== cursor) onJump(i);
    },
    end: () => {
      setScrub(undefined);
      if (onPick && lastScrub.current !== undefined) onPick(lastScrub.current);
      lastScrub.current = undefined;
    },
    tap: (px) => (onPick ?? onJump)?.(indexAt(px, W, N)),
  };
  // Stable configs that call the latest handlers, so scrubbing doesn't reconfigure the native recognisers.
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
  const both = useCompetingGestures(pan, tap);

  const at = scrub ?? cursor;
  const readout = at === undefined ? undefined : describe(at);
  const r = big ? 4.5 : 3;

  const chart = (
    <View
      style={[s.chart, { height }]}
      onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}
      accessibilityLabel="Evaluation, move by move"
      accessibilityValue={readout ? { text: readout } : undefined}
      accessibilityRole={onJump ? 'adjustable' : 'image'}
      testID={testID}
    >
      {W > 0 && (
        <Svg width={W} height={height}>
          <Rect x={0} y={0} width={W} height={height} fill={EVAL_DARK} />
          <Path d={area} fill={EVAL_LIGHT} />
          <Line x1={0} x2={W} y1={height / 2} y2={height / 2} stroke={MIDLINE} strokeWidth={1} />
          {dividers.map((d) => (
            <Line key={d.name} x1={x(d.ply)} x2={x(d.ply)} y1={0} y2={height} stroke={color.ruleStrong} strokeWidth={1} strokeDasharray="2 3" />
          ))}
          {scrub !== undefined && scrub !== cursor && <Line x1={x(scrub)} x2={x(scrub)} y1={0} y2={height} stroke={color.text2} strokeOpacity={0.6} />}
          {cursor !== undefined && <Line x1={x(cursor)} x2={x(cursor)} y1={0} y2={height} stroke={color.accent} strokeWidth={1.5} />}
          {dots.map((m) => (
            <Circle key={m.i} cx={x(m.i)} cy={y(m.w!)} r={r} fill={CLASS_COLOR[m.cls]} stroke={color.bg} strokeWidth={1.5} />
          ))}
        </Svg>
      )}
    </View>
  );
  if (!onJump && !onPick) return chart;
  return <GestureDetector gesture={onJump ? both : tap}>{chart}</GestureDetector>;
}

interface PhaseStart {
  name: 'Opening' | 'Middlegame' | 'Endgame';
  ply: number;
}

/** Where each phase the game reached begins, as a position index. */
function phaseStarts(data: Pick<ReviewData, 'phase'>): PhaseStart[] {
  const out: PhaseStart[] = [{ name: 'Opening', ply: 0 }];
  const ph = data.phase;
  if (ph?.middlegameStart !== undefined && ph.middlegameStart !== ph.endgameStart) out.push({ name: 'Middlegame', ply: ph.middlegameStart });
  if (ph?.endgameStart !== undefined) out.push({ name: 'Endgame', ply: ph.endgameStart });
  return out;
}

const LABEL_EM = 0.55;

/** The phase names under the evaluation line, each at its divider, and the last move number at the end when there's room. */
export function PhaseLabels({ data }: { data: ReviewData }) {
  const [W, setW] = useState(0);
  const N = data.plies.length;
  const last = data.plies[N - 1];
  const labels: { text: string; at: number }[] = phaseStarts(data).map((p) => ({ text: p.name, at: N ? (p.ply / N) * W : 0 }));
  const width = (t: string) => t.length * 11 * LABEL_EM;
  const placed: { text: string; left: number }[] = [];
  for (const l of labels) {
    const w = width(l.text);
    const left = l.at === 0 ? 0 : Math.min(W - w, Math.max(0, l.at - w / 2));
    const prev = placed[placed.length - 1];
    if (prev && left < prev.left + width(prev.text) + space(3)) continue;
    placed.push({ text: l.text, left });
  }
  if (last) {
    const text = `Move ${last.moveNumber}`;
    const prev = placed[placed.length - 1];
    if (!prev || prev.left + width(prev.text) + space(3) <= W - width(text)) placed.push({ text, left: -1 });
  }
  return (
    <View style={s.labels} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {W > 0 &&
        placed.map((l) => (
          <Text key={l.text} style={[s.label, l.left < 0 ? { right: 0 } : { left: l.left }]} numberOfLines={1}>
            {l.text}
          </Text>
        ))}
    </View>
  );
}

/** Both clocks over the game: White solid, Black dashed. */
export function ClockChart({ data, height = 96 }: { data: ReviewData; height?: number }) {
  const [W, setW] = useState(0);
  const N = data.plies.length;
  const paths = useMemo(() => {
    if (!data.time?.hasClocks || !W) return null;
    const base = data.game.timeControl.baseSec * 1000;
    const after = data.time.clockAfterMs;
    const max = Math.max(base, ...after.filter((c): c is number => c !== undefined), 1);
    const y = (ms: number) => height - (ms / max) * (height - 2);
    const px = (i: number) => (N ? (i / N) * W : 0);
    const series = (c: 'w' | 'b') => {
      const pts: Pt[] = base ? [[px(0), y(base)]] : [];
      data.plies.forEach((p, i) => {
        if (p.color === c && after[i] !== undefined) pts.push([px(i + 1), y(after[i]!)]);
      });
      return monotonePath(pts);
    };
    return { w: series('w'), b: series('b') };
  }, [data.time, data.plies, data.game.timeControl.baseSec, W, N, height]);
  return (
    <View style={s.small}>
      <View style={{ height }} onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))} accessibilityLabel="Clocks over the game">
        {paths && (
          <Svg width={W} height={height}>
            <Grid W={W} height={height} />
            <Path d={paths.w} fill="none" stroke={EVAL_LIGHT} strokeWidth={1.5} />
            <Path d={paths.b} fill="none" stroke={CLOCK_BLACK} strokeWidth={1.5} strokeDasharray="4 3" />
          </Svg>
        )}
      </View>
      <View style={s.legend}>
        <View style={s.legendItem}>
          <View style={[s.legendLine, { backgroundColor: EVAL_LIGHT }]} />
          <Text style={s.legendText}>{data.game.white.name}</Text>
        </View>
        <View style={s.legendItem}>
          <View style={[s.legendLine, { backgroundColor: CLOCK_BLACK }]} />
          <Text style={s.legendText}>{data.game.black.name}</Text>
        </View>
      </View>
    </View>
  );
}

/** The material balance over the game, White up above the middle line. */
export function MaterialChart({ data, height = 80 }: { data: ReviewData; height?: number }) {
  const [W, setW] = useState(0);
  const N = data.plies.length;
  const paths = useMemo(() => {
    if (!data.material || !W) return null;
    const bal = data.material.series.map((p) => p.balance);
    const m = Math.max(5, ...bal.map((b) => Math.abs(b)));
    const mid = height / 2;
    return steppedPaths(bal, (i) => (N ? (i / N) * W : 0), (b) => mid - (b / m) * (mid - 4), mid);
  }, [data.material, W, N, height]);
  return (
    <View style={{ height }} onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))} accessibilityLabel="Material over the game">
      {paths && (
        <Svg width={W} height={height}>
          <Grid W={W} height={height} />
          <Line x1={0} x2={W} y1={height / 2} y2={height / 2} stroke={color.ruleStrong} />
          <Path d={paths.area} fill={color.text} fillOpacity={0.08} />
          <Path d={paths.line} fill="none" stroke={color.text2} strokeWidth={1.5} />
        </Svg>
      )}
    </View>
  );
}

function Grid({ W, height }: { W: number; height: number }) {
  return (
    <>
      {[0.25, 0.5, 0.75].map((f) => (
        <Line key={f} x1={0} x2={W} y1={height * f} y2={height * f} stroke={GRID} />
      ))}
      <Line x1={0} x2={W} y1={height - 0.5} y2={height - 0.5} stroke={color.ruleStrong} />
    </>
  );
}

const s = StyleSheet.create({
  chart: { borderRadius: 4, overflow: 'hidden' },
  labels: { height: 16, marginTop: space(1) + 2 },
  label: { position: 'absolute', top: 0, fontFamily: font.sans, fontSize: 11, lineHeight: 15, color: color.text3 },
  small: { gap: space(2) },
  legend: { flexDirection: 'row', gap: space(4), height: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  legendLine: { width: 16, height: 2 },
  legendText: { fontFamily: font.sans, fontSize: 12, color: color.text3 },
});
