import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, Pressable, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import type { EngineLine } from '@margin/core/types';
import type { LiveEvent } from '@margin/core/engine/types';
import { composeBubble } from '@margin/core/explain/bubble';
import { formatEval } from '@margin/core/maths/winprob';
import { variationLabels, type Variation } from '@margin/core/analysis/variation';
import { moveLabel } from '@margin/app/lib/format';
import { Button } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { ClassGlyph } from './ClassGlyph';
import { CLASS_COLOR, CLASS_LABEL } from './glyphs';
import type { TextType } from './layout';
import { exploreFact, noBreak, numberedLine, perspectiveOf } from './logic';
import type { ReviewData } from './useReviewData';

export interface Status {
  text: string;
  /** 0..1 when the review is running. */
  fraction?: number;
  action?: { label: string; onPress(): void };
}

/** Where the review stands, with a hairline of progress while it runs. */
export function StatusLine({ status }: { status: Status }) {
  return (
    <View style={s.status}>
      <View style={s.statusRow}>
        <Text style={s.statusText} numberOfLines={2}>
          {status.text}
        </Text>
        {status.action && <Button label={status.action.label} variant="quiet" onPress={status.action.onPress} style={s.statusAction} />}
      </View>
      {status.fraction !== undefined && (
        <View style={s.progress}>
          <View style={[s.progressFill, { width: `${Math.round(Math.max(0, Math.min(1, status.fraction)) * 100)}%` }]} />
        </View>
      )}
    </View>
  );
}

/** Rows of the panel that depend on the screen. */
export interface PanelRows {
  head: number;
  gap: number;
  type: TextType;
  /** Engine lines shown under the explanation when there is room: one on a phone, three beside the board. */
  lines: 1 | 3;
}

/** The current move: its class in colour, its explanation and the engine's line before it. */
export function MovePanel({ data, cursor, rows }: { data: ReviewData; cursor: number; rows: PanelRows }) {
  const i = cursor - 1;
  const ply = cursor > 0 ? data.plies[i] : undefined;
  const cls = ply ? data.classify?.moves[i] : undefined;
  const facts = ply ? data.explain?.facts[i] : undefined;
  const before = ply ? data.evals[i] : data.evals[0];
  const fenBefore = ply ? ply.fenBefore : data.game.initialFen;
  const bubble = useMemo(() => {
    if (!ply || !facts) return undefined;
    return composeBubble(facts, { perspective: perspectiveOf(data.game.myColor, ply.color), lastBook: data.opening?.lastBookPly === i });
  }, [ply, facts, data.game.myColor, data.opening?.lastBookPly, i]);

  const lines = before && before.lines.length > 0 && !before.terminal ? before.lines : undefined;
  const after = lines ? (
    rows.lines === 3 ? (
      <View style={s.lines}>
        <Text style={s.linesTitle}>{ply ? `Engine lines before ${moveLabel(ply.moveNumber, ply.color)} ${ply.san}` : 'Engine lines'}</Text>
        {lines.slice(0, 3).map((l) => (
          <EngineRow key={l.rank} line={l} fen={fenBefore} played={!!ply && l.pvUci[0] === ply.uci} />
        ))}
      </View>
    ) : (
      <EngineRow line={lines[0]!} fen={fenBefore} played={!!ply && lines[0]!.pvUci[0] === ply.uci} label="Best" />
    )
  ) : undefined;

  if (!ply) {
    const opening = data.opening?.opening?.name;
    return (
      <View style={[s.panel, { gap: rows.gap }]}>
        <View style={[s.head, { height: rows.head }]}>
          <Text style={s.startHead}>Start position</Text>
          <View style={s.flex} />
          {data.evals[0] && <Text style={s.eval}>{formatEval(data.evals[0].lines[0])}</Text>}
        </View>
        {data.game.analysedAt ? (
          <FitBody
            key={`start-${rows.type.fontSize}`}
            gap={rows.gap}
            type={rows.type}
            after={after}
            render={(t) => (
              <Text style={[s.sentence, t]}>
                {opening ? <Text style={s.opening}>{`${opening}\n`}</Text> : null}
                <Text style={s.startText}>Let’s go through the game. Next key moment takes you from one to the next.</Text>
              </Text>
            )}
          />
        ) : (
          <View style={s.flex} />
        )}
      </View>
    );
  }

  return (
    <View style={[s.panel, { gap: rows.gap }]}>
      <View style={[s.head, { height: rows.head }]}>
        {cls && <ClassGlyph cls={cls.cls} size={18} />}
        {cls && <Text style={[s.cls, { color: CLASS_COLOR[cls.cls] }]}>{CLASS_LABEL[cls.cls]}</Text>}
        <Text style={s.moveName} numberOfLines={1}>
          {moveLabel(ply.moveNumber, ply.color)} {ply.san}
        </Text>
        <View style={s.flex} />
        {bubble && <Text style={s.eval}>{bubble.evalText}</Text>}
      </View>
      <FitBody
        key={`${cursor}-${rows.type.fontSize}-${bubble ? 1 : 0}`}
        gap={rows.gap}
        type={rows.type}
        after={after}
        render={(t) =>
          bubble ? (
            <Text style={[s.sentence, t]} selectable>
              {noBreak(bubble.sentence)}
            </Text>
          ) : (
            <Text style={s.quiet}>{data.analysing ? 'Waiting for the engine' : 'Not reviewed yet'}</Text>
          )
        }
      />
    </View>
  );
}

/** Retry and next key moment, under the move panel. The report opens from the header. */
export function PanelActions({ height, onRetry, onNextKey }: { height: number; onRetry?: () => void; onNextKey?: () => void }) {
  const b = { height };
  return (
    <View style={[s.actions, { height }]}>
      {onRetry && <Button label="Retry" onPress={onRetry} style={b} testID="retry" />}
      {onNextKey && <Button label="Next key moment" onPress={onNextKey} style={b} testID="next-key" />}
    </View>
  );
}

const SCALES = [0.92, 0.85, 0.78, 0.72, 0.66, 0.6] as const;
const scaled = (t: TextType, k: number): TextType => ({ fontSize: Math.round(t.fontSize * k * 2) / 2, lineHeight: Math.round(t.lineHeight * k) });

/**
 * The explanation in whatever room the panel has, then `after` if it still
 * fits. Text is never clipped: a long explanation takes the engine line's row
 * first, and only shrinks if it needs more than that. Heights are measured on
 * hidden copies, so the visible text doesn't jump while it's worked out.
 */
export function FitBody({ type, render, after, gap }: { type: TextType; render(t: TextType): ReactNode; after?: ReactNode; gap: number }) {
  const [room, setRoom] = useState(0);
  const [hs, setHs] = useState<Record<string, number>>({});
  const measure = (k: string) => (e: LayoutChangeEvent) => {
    const v = e.nativeEvent.layout.height;
    setHs((m) => (m[k] === v ? m : { ...m, [k]: v }));
  };
  const natural = hs['1'];
  const afterH = after ? hs.after : 0;
  const known = room > 0 && natural !== undefined && afterH !== undefined;
  const overflow = known && natural > room + 0.5;
  const showAfter = !!after && known && natural + gap + afterH <= room + 0.5;
  let k = 1;
  if (overflow) {
    const fit = SCALES.find((x) => hs[x] !== undefined && hs[x] <= room + 0.5);
    k = fit ?? (SCALES.every((x) => hs[x] !== undefined) ? SCALES[SCALES.length - 1] : 1);
  }
  return (
    <View style={s.fit} onLayout={(e) => setRoom(e.nativeEvent.layout.height)}>
      {render(k === 1 ? type : scaled(type, k))}
      {showAfter && <View style={{ marginTop: gap }}>{after}</View>}
      <View style={s.measure} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View onLayout={measure('1')}>{render(type)}</View>
        {after ? <View onLayout={measure('after')}>{after}</View> : null}
        {overflow &&
          SCALES.map((x) => (
            <View key={x} onLayout={measure(String(x))}>
              {render(scaled(type, x))}
            </View>
          ))}
      </View>
    </View>
  );
}

function EngineRow({ line, fen, played, label }: { line: EngineLine; fen: string; played?: boolean; label?: string }) {
  return (
    <View style={s.line}>
      {label ? <Text style={s.lineLabel}>{label}</Text> : null}
      <Text style={[s.lineEval, !!label && s.lineEvalTight]}>{formatEval(line)}</Text>
      <Text style={[s.lineMoves, played && s.linePlayed]} numberOfLines={1}>
        {numberedLine(fen, line.pvUci, 9)}
      </Text>
    </View>
  );
}

/** The line being tried, in one row that scrolls to keep the current move in view. */
function VariationLine({ variation, onGoto, height }: { variation: Variation; onGoto(n: number): void; height: number }) {
  const labels = variationLabels(variation);
  const ref = useRef<ScrollViewInstance>(null);
  const xs = useRef<{ x: number; w: number }[]>([]);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const l = xs.current[variation.at - 1];
    if (l && width) ref.current?.scrollTo({ x: Math.max(0, l.x + l.w - width + space(4)), animated: true });
  }, [variation.at, variation.moves.length, width]);
  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[s.xpLine, { height }]}
      contentContainerStyle={s.xpContent}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      {variation.moves.map((m, k) => (
        <Pressable
          key={k}
          onPress={() => onGoto(k + 1)}
          onLayout={(e) => (xs.current[k] = { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width })}
          hitSlop={4}
          style={[s.xpMove, k + 1 === variation.at && s.xpMoveOn]}
          accessibilityRole="button"
        >
          <Text style={[s.xpSan, k + 1 === variation.at && s.sanOn]}>
            {labels[k] ? <Text style={s.xpNum}>{labels[k]} </Text> : null}
            {m.san}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** The panel while the user tries a line that wasn't played: engine facts only, no grades. */
export function ExplorePanel({
  variation,
  fen,
  live,
  error,
  before,
  onGoto,
  rows,
}: {
  variation: Variation;
  fen: string;
  live?: LiveEvent;
  error?: string;
  before?: EngineLine;
  onGoto(n: number): void;
  rows: PanelRows;
}) {
  const mv = variation.moves[variation.at - 1]!;
  const after = live?.lines[0];
  const terminal = mv.mate ? 'checkmate' : live?.terminal;
  const fact = exploreFact(mv, before, live, terminal);
  const engine = terminal ? (
    <Text style={s.quiet}>{terminal === 'checkmate' ? 'Checkmate' : terminal === 'stalemate' ? 'Stalemate' : 'Draw by insufficient material'}</Text>
  ) : after ? (
    <EngineRow line={after} fen={fen} label="Best" />
  ) : (
    <Text style={s.quiet}>{error ? 'Stockfish is not ready' : 'Thinking'}</Text>
  );
  const factType = { fontSize: rows.type.fontSize - 2, lineHeight: rows.type.lineHeight - 2 };
  return (
    <View style={[s.panel, { gap: rows.gap }]}>
      <VariationLine variation={variation} onGoto={onGoto} height={Math.max(28, rows.head)} />
      <FitBody
        key={`${fact}-${factType.fontSize}`}
        gap={rows.gap}
        type={factType}
        after={<View style={s.engine}>{engine}</View>}
        render={(t) => <Text style={[s.fact, t]}>{fact}</Text>}
      />
    </View>
  );
}

const s = StyleSheet.create({
  panel: { flex: 1, gap: space(2) },
  flex: { flex: 1 },
  fit: { flex: 1, overflow: 'hidden' },
  measure: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 },
  status: { gap: space(2), marginBottom: space(1) },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 32 },
  statusText: { flex: 1, fontFamily: font.sans, fontSize: 14, color: color.text2, fontVariant: ['tabular-nums'] },
  statusAction: { height: 32 },
  progress: { height: 2, backgroundColor: color.rule },
  progressFill: { height: 2, backgroundColor: color.text2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  cls: { fontFamily: font.sansSemi, fontSize: 14 },
  moveName: { flexShrink: 1, fontFamily: font.mono, fontSize: 13, color: color.text3 },
  eval: { fontFamily: font.mono, fontSize: 13, color: color.text2, fontVariant: ['tabular-nums'] },
  sentence: { fontFamily: font.serif, color: color.text },
  opening: { fontFamily: font.serifMedium },
  startHead: { fontFamily: font.sansSemi, fontSize: 14, color: color.text },
  startText: { color: color.text2 },
  quiet: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text3 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  lines: { gap: space(1), paddingTop: space(3), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule },
  linesTitle: { fontFamily: font.sans, fontSize: 12, color: color.text3, marginBottom: space(1) },
  line: { flexDirection: 'row', alignItems: 'center', gap: space(2), height: 20 },
  lineLabel: { fontFamily: font.sans, fontSize: 12, color: color.text3 },
  lineEval: {
    minWidth: 48,
    textAlign: 'right',
    paddingRight: space(2),
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: color.rule,
    fontFamily: font.mono,
    fontSize: 12,
    color: color.text,
    fontVariant: ['tabular-nums'],
  },
  lineEvalTight: { minWidth: 0 },
  lineMoves: { flex: 1, fontFamily: font.mono, fontSize: 12, color: color.text2 },
  linePlayed: { color: color.text },
  engine: { minHeight: 20, justifyContent: 'center' },
  xpLine: { flexGrow: 0, marginHorizontal: -space(1) },
  xpContent: { alignItems: 'center', gap: space(1) },
  xpMove: { height: 28, justifyContent: 'center', paddingHorizontal: space(1), borderBottomWidth: 2, borderBottomColor: 'transparent' },
  xpMoveOn: { borderBottomColor: color.accent },
  xpSan: { fontFamily: font.mono, fontSize: 14, color: color.text2 },
  sanOn: { color: color.text },
  xpNum: { color: color.text3, fontSize: 12 },
  fact: { fontFamily: font.sans, color: color.text },
});
