import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import type { EngineLine } from '@margin/core/types';
import type { LiveEvent } from '@margin/core/engine/types';
import { composeBubble } from '@margin/core/explain/bubble';
import { formatEval } from '@margin/core/maths/winprob';
import { variationLabels, type Variation } from '@margin/core/analysis/variation';
import type { Balance } from '@margin/core/positional/balance';
import type { Threat } from '@margin/core/explain/threat';
import { Button } from '../../design/components';
import { Fade } from '../../design/Fade';
import { Icon } from '../../design/icons';
import { color, font, space } from '../../design/tokens';
import { ClassGlyph } from './ClassGlyph';
import { CLASS_COLOR, CLASS_LABEL } from './glyphs';
import { useSettings } from '../../data/settings';
import { exploreFact, noBreak, numberedLine, perspectiveOf } from './logic';
import type { ReviewData } from './useReviewData';

/** Where the review stands while it runs, or why there's nothing to show. */
export interface Status {
  text: string;
  /** 0..1 while the review runs. */
  fraction?: number;
  action?: { label: string; onPress(): void };
}

/**
 * The coach's note under the board. Only the note scrolls: when its text is
 * taller than the room it has, it scrolls under soft fades and nothing else
 * on the screen moves.
 */
export function NoteScroll({ children, follow, testID }: { children: ReactNode; /** When this changes, the note scrolls to its end, to show what was just added. */ follow?: unknown; testID?: string }) {
  const [room, setRoom] = useState(0);
  const [content, setContent] = useState(0);
  const [atEnd, setAtEnd] = useState(true);
  const [atTop, setAtTop] = useState(true);
  const ref = useRef<ScrollViewInstance>(null);
  const over = content > room + 1;
  const followed = useRef(follow);
  const pending = useRef(false);
  useEffect(() => {
    if (followed.current === follow) return;
    followed.current = follow;
    pending.current = true;
    const id = requestAnimationFrame(() => ref.current?.scrollToEnd({ animated: true }));
    return () => cancelAnimationFrame(id);
  }, [follow]);
  useEffect(() => {
    setAtEnd(!over);
    // The scroll bar shows for a moment, so it's clear there's more below.
    if (over) ref.current?.flashScrollIndicators();
  }, [over]);
  return (
    <View style={s.flex} onLayout={(e) => setRoom(e.nativeEvent.layout.height)}>
      <ScrollView
        ref={ref}
        style={s.flex}
        contentContainerStyle={s.scrollContent}
        onContentSizeChange={(_, h) => {
          setContent(h);
          if (pending.current) ref.current?.scrollToEnd({ animated: true });
          pending.current = false;
        }}
        onScroll={(e) => {
          const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
          setAtEnd(contentOffset.y + layoutMeasurement.height >= contentSize.height - 2);
          setAtTop(contentOffset.y <= 2);
        }}
        scrollEventThrottle={32}
        scrollEnabled={over}
        indicatorStyle="white"
        testID={testID}
      >
        {children}
      </ScrollView>
      {over && !atTop && <Fade side="top" size={16} />}
      {over && !atEnd && <Fade side="bottom" size={28} />}
    </View>
  );
}

export function StatusNote({ status }: { status: Status }) {
  return (
    <View style={s.status} testID="review-status">
      <Text style={s.statusText}>{status.text}</Text>
      {status.fraction !== undefined && (
        <View style={s.progress}>
          <View style={[s.progressFill, { width: `${Math.round(Math.max(0, Math.min(1, status.fraction)) * 100)}%` }]} />
        </View>
      )}
      {status.action && (
        <View style={s.statusAction}>
          <Button label={status.action.label} onPress={status.action.onPress} />
        </View>
      )}
    </View>
  );
}

/** The current move: its verdict, the explanation, and the better line with Retry. */
export function MoveNote({ data, cursor, lines, why, onRetry }: { data: ReviewData; cursor: number; lines: 1 | 3; why?: Why; onRetry?: () => void }) {
  const short = useSettings((x) => x.values.notes === 'short');
  const i = cursor - 1;
  const ply = data.plies[i]!;
  const cls = data.classify?.moves[i];
  const facts = data.explain?.facts[i];
  const before = data.evals[i];
  const bubble = useMemo(
    () => (facts ? composeBubble(facts, { perspective: perspectiveOf(data.game.myColor, ply.color), lastBook: data.opening?.lastBookPly === i }) : undefined),
    [facts, data.game.myColor, ply.color, data.opening?.lastBookPly, i],
  );
  const lead = `${ply.san} is `;
  const verdict = bubble?.headline.startsWith(lead) ? bubble.headline.slice(lead.length) : cls ? CLASS_LABEL[cls.cls].toLowerCase() : undefined;
  const evalText = bubble?.evalText ?? (data.evals[cursor] ? formatEval(data.evals[cursor]!.lines[0]) : '');
  const best = before && !before.terminal ? before.lines[0] : undefined;
  const showBest = !!best?.pvUci[0] && best.pvUci[0] !== ply.uci && cls?.cls !== 'book' && cls?.cls !== 'forced';

  return (
    <View>
      <View style={s.head}>
        {cls && <ClassGlyph cls={cls.cls} size={20} />}
        <Text style={s.headline} numberOfLines={1}>
          {verdict ? lead : ply.san}
          {verdict ? <Text style={{ color: cls ? CLASS_COLOR[cls.cls] : color.text }}>{verdict}</Text> : null}
        </Text>
        <View style={s.flex} />
        <EvalWhy text={evalText} why={why} />
      </View>
      {bubble ? (
        <>
          <Text style={s.sentence}>{noBreak(bubble.sentence)}</Text>
          {!short && bubble.note && <Text style={s.note}>{noBreak(bubble.note)}</Text>}
          {!short && bubble.tip && (
            <Text style={s.note}>
              <Text style={s.tipLead}>Next time:</Text> {bubble.tip.charAt(0).toLowerCase() + bubble.tip.slice(1)}
            </Text>
          )}
        </>
      ) : (
        <Text style={s.quiet}>{data.analysing ? (cls ? 'Working out why' : 'Waiting for the engine') : 'This move has no explanation yet'}</Text>
      )}
      {lines === 3 && before && !before.terminal && before.lines.length > 1 ? (
        <EngineLines lines={before.lines} fen={ply.fenBefore} played={ply.uci} onRetry={onRetry} />
      ) : showBest || onRetry ? (
        <LineRow label="Best line" fen={ply.fenBefore} line={showBest ? best : undefined} onRetry={onRetry} />
      ) : null}
    </View>
  );
}

/** What asks "Why is White better?", and the question in full for VoiceOver. */
export interface Why {
  question: string;
  onPress(): void;
}

/** The evaluation, and beside it a way to ask what it rests on. */
function EvalWhy({ text, why }: { text: string; why?: Why }) {
  if (!why) return <Text style={s.eval}>{text}</Text>;
  return (
    <Pressable onPress={why.onPress} hitSlop={12} style={({ pressed }) => [s.evalWhy, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel={`${text}. ${why.question}`} testID="why">
      <Text style={s.eval}>{text}</Text>
      <Text style={s.evalAsk}>Why?</Text>
    </Pressable>
  );
}

/** The same question as a row, for a line being explored. */
export function WhyRow({ question, onPress, testID = 'why' }: { question: string; onPress(): void; testID?: string }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.whyRow, pressed && s.pressed]} accessibilityRole="button" testID={testID}>
      <Text style={s.whyText}>{question}</Text>
      <Icon name="next" color={color.text3} size={18} />
    </Pressable>
  );
}

/** The answer: a few plain points about the position on the board. Tapping one draws it there. */
export function WhyNote({ balance, at, threat, onPoint, onThreat, onClose }: { balance: Balance; /** The point drawn on the board; -1 for the threat. */ at: number; threat?: Threat | 'checking' | 'failed'; onPoint(i: number): void; onThreat(): void; onClose(): void }) {
  const lines = balance.but ? [...balance.lines, balance.but] : balance.lines;
  return (
    <View testID="why-note">
      <View style={s.head}>
        <Text style={s.headline}>{balance.headline}</Text>
        <View style={s.flex} />
        <Pressable onPress={onClose} hitSlop={12} style={({ pressed }) => pressed && s.pressed} accessibilityRole="button" testID="why-close">
          <Text style={s.whyText}>Back to the move</Text>
        </Pressable>
      </View>
      {lines.map((l, i) => {
        const drawn = l.rings.length + l.arrows.length > 0;
        const text = l === balance.but ? `But ${/^(White|Black)\b/.test(l.text) ? l.text : l.text.charAt(0).toLowerCase() + l.text.slice(1)}` : l.text;
        return (
          <Pressable
            key={i}
            disabled={!drawn}
            onPress={() => onPoint(i)}
            style={({ pressed }) => [s.whyPoint, drawn && i === at && s.whyPointOn, pressed && s.pressed]}
            accessibilityRole={drawn ? 'button' : 'text'}
            accessibilityState={drawn ? { selected: i === at } : undefined}
            accessibilityHint={drawn ? 'Draws it on the board' : undefined}
          >
            <Text style={[s.whyPointText, drawn && i === at && s.whyPointTextOn]}>{noBreak(text)}</Text>
          </Pressable>
        );
      })}
      {at === -1 ? (
        <View style={[s.whyPoint, s.whyPointOn]}>
          <Text style={[s.whyPointText, s.whyPointTextOn]} accessibilityLiveRegion="polite" testID="threat-text">
            {!threat || threat === 'checking' ? 'Looking for the threat' : threat === 'failed' ? 'Stockfish couldn’t check this position.' : noBreak(threat.text)}
          </Text>
        </View>
      ) : (
        <WhyRow question="What’s the threat?" onPress={onThreat} testID="threat" />
      )}
    </View>
  );
}

/** Before the first move: the opening, and what Next does. */
export function StartNote({ data }: { data: ReviewData }) {
  const opening = data.opening?.opening;
  const ev = data.evals[0]?.lines[0];
  return (
    <View>
      <View style={s.head}>
        <Text style={s.headline}>Start position</Text>
        <View style={s.flex} />
        {ev && <Text style={s.eval}>{formatEval(ev)}</Text>}
      </View>
      {opening && (
        <Text style={s.sentence}>
          {opening.name}
          <Text style={s.eco}> {opening.eco}</Text>
        </Text>
      )}
      <Text style={s.hint}>Next takes you through the game, move by move.</Text>
    </View>
  );
}

/** A line the user is trying on the board: engine facts only, no grades. */
export function ExploreNote({
  variation,
  fen,
  live,
  error,
  before,
  why,
  onGoto,
}: {
  variation: Variation;
  fen: string;
  live?: LiveEvent;
  error?: string;
  before?: EngineLine;
  why?: ReactNode;
  onGoto(n: number): void;
}) {
  const mv = variation.moves[variation.at - 1];
  const terminal = mv?.mate ? 'checkmate' : live?.terminal;
  const best = live?.lines[0];
  return (
    <View>
      <VariationLine variation={variation} onGoto={onGoto} />
      {mv ? <Text style={s.sentence}>{exploreFact(mv, before, live, terminal)}</Text> : <Text style={s.quiet}>Play a move on the board to try a line</Text>}
      {terminal ? (
        <Text style={s.quiet}>{terminal === 'checkmate' ? 'Checkmate' : terminal === 'stalemate' ? 'Stalemate' : 'Draw by insufficient material'}</Text>
      ) : best ? (
        <LineRow label="Best line" fen={fen} line={best} withEval />
      ) : (
        <Text style={s.quiet}>{error ? 'Stockfish is not ready' : 'Thinking'}</Text>
      )}
      {why}
    </View>
  );
}

/** "Best line  13… Ne6 14. Rg1+ Ng5 15. h4   Retry": one line, the first move in full ink. */
function LineRow({ label, fen, line, onRetry, withEval }: { label: string; fen: string; line?: EngineLine; onRetry?: () => void; withEval?: boolean }) {
  const full = line ? numberedLine(fen, line.pvUci, 8) : '';
  const first = line ? numberedLine(fen, line.pvUci.slice(0, 1)) : '';
  return (
    <View style={s.lineRow}>
      {line ? (
        <>
          <Text style={s.lineLabel}>{label}</Text>
          {withEval && <Text style={s.lineEval}>{formatEval(line)}</Text>}
          <Text style={s.lineMoves} numberOfLines={1}>
            <Text style={s.lineFirst}>{first}</Text>
            {full.slice(first.length)}
          </Text>
        </>
      ) : (
        <View style={s.flex} />
      )}
      {onRetry && (
        <Pressable onPress={onRetry} hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }} style={({ pressed }) => [s.retry, pressed && s.pressed]} accessibilityRole="button" testID="retry">
          <Icon name="retry" color={color.text} size={18} />
          <Text style={s.retryText}>Retry</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Beside the board there's room for the engine's three best lines before the move. */
function EngineLines({ lines, fen, played, onRetry }: { lines: EngineLine[]; fen: string; played: string; onRetry?: () => void }) {
  return (
    <View style={s.lines}>
      <View style={s.linesHead}>
        <Text style={s.lineLabel}>Engine lines</Text>
        <View style={s.flex} />
        {onRetry && (
          <Pressable onPress={onRetry} hitSlop={8} style={({ pressed }) => [s.retry, pressed && s.pressed]} accessibilityRole="button" testID="retry">
            <Icon name="retry" color={color.text} size={18} />
            <Text style={s.retryText}>Retry</Text>
          </Pressable>
        )}
      </View>
      {lines.slice(0, 3).map((l) => (
        <View key={l.rank} style={s.engineRow}>
          <Text style={s.lineEvalWide}>{formatEval(l)}</Text>
          <Text style={[s.lineMoves, l.pvUci[0] === played && s.lineFirst]} numberOfLines={1}>
            {numberedLine(fen, l.pvUci, 8)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The line being tried, in one row that keeps the current move in view. */
function VariationLine({ variation, onGoto }: { variation: Variation; onGoto(n: number): void }) {
  const labels = variationLabels(variation);
  const ref = useRef<ScrollViewInstance>(null);
  const xs = useRef<{ x: number; w: number }[]>([]);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const l = xs.current[variation.at - 1];
    if (l && width) ref.current?.scrollTo({ x: Math.max(0, l.x + l.w - width + space(4)), animated: true });
  }, [variation.at, variation.moves.length, width]);
  return (
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} style={s.xpLine} contentContainerStyle={s.xpContent} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {variation.moves.map((m, k) => (
        <Pressable
          key={k}
          onPress={() => onGoto(k + 1)}
          onLayout={(e) => (xs.current[k] = { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width })}
          hitSlop={6}
          style={s.xpMove}
          accessibilityRole="button"
        >
          {labels[k] ? <Text style={s.xpNum}>{labels[k]}</Text> : null}
          <View>
            <Text style={[s.xpSan, k + 1 === variation.at && s.xpSanOn]}>{m.san}</Text>
            {k + 1 === variation.at && <View style={s.xpUnderline} />}
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: { paddingBottom: space(2) },
  status: { gap: space(3), paddingTop: space(1) },
  statusText: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2, fontVariant: ['tabular-nums'] },
  statusAction: { flexDirection: 'row' },
  progress: { height: 1, backgroundColor: color.ruleStrong },
  progressFill: { height: 1, backgroundColor: color.text },
  head: { flexDirection: 'row', alignItems: 'center', gap: space(2), height: 24 },
  headline: { flexShrink: 1, fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  eval: { fontFamily: font.mono, fontSize: 14, color: color.text2, fontVariant: ['tabular-nums'] },
  evalWhy: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  evalAsk: { fontFamily: font.sansMedium, fontSize: 14, color: color.text, textDecorationLine: 'underline', textDecorationColor: color.ruleStrong },
  note: { marginTop: space(1), fontFamily: font.sans, fontSize: 15, lineHeight: 21, color: color.text2 },
  tipLead: { fontFamily: font.sansMedium, color: color.text },
  whyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, marginTop: space(1), borderTopWidth: 1, borderTopColor: color.rule },
  whyText: { fontFamily: font.sansMedium, fontSize: 14, color: color.text2 },
  whyPoint: { marginTop: space(2), minHeight: 32, justifyContent: 'center', paddingLeft: space(3), borderLeftWidth: 2, borderLeftColor: color.rule },
  whyPointOn: { borderLeftColor: color.accent },
  whyPointText: { fontFamily: font.sans, fontSize: 16, lineHeight: 22, color: color.text2 },
  whyPointTextOn: { color: color.text },
  sentence: { marginTop: space(2), fontFamily: font.serif, fontSize: 19, lineHeight: 26, color: color.text },
  eco: { fontFamily: font.mono, fontSize: 14, color: color.text3 },
  hint: { marginTop: space(2), fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
  quiet: { marginTop: space(2), fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text3 },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(2) + 2,
    marginTop: space(3),
    height: 36,
    paddingTop: space(1),
    borderTopWidth: 1,
    borderTopColor: color.rule,
  },
  lineLabel: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  lineEval: { fontFamily: font.mono, fontSize: 14, color: color.text, fontVariant: ['tabular-nums'] },
  lineEvalWide: { width: 52, fontFamily: font.mono, fontSize: 13, color: color.text, fontVariant: ['tabular-nums'] },
  lineMoves: { flex: 1, fontFamily: font.mono, fontSize: 14, color: color.text2 },
  lineFirst: { color: color.text },
  retry: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 2, borderRadius: 6 },
  retryText: { fontFamily: font.sansMedium, fontSize: 14, color: color.text },
  pressed: { opacity: 0.6 },
  lines: { marginTop: space(3), paddingTop: space(2), borderTopWidth: 1, borderTopColor: color.rule, gap: space(1) },
  linesHead: { flexDirection: 'row', alignItems: 'center', height: 32 },
  engineRow: { flexDirection: 'row', alignItems: 'center', height: 24 },
  xpLine: { flexGrow: 0, height: 28 },
  xpContent: { alignItems: 'center', gap: space(3) },
  xpMove: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 28 },
  xpNum: { fontFamily: font.mono, fontSize: 15, color: color.text3 },
  xpSan: { fontFamily: font.mono, fontSize: 15, color: color.text2 },
  xpSanOn: { color: color.text },
  xpUnderline: { position: 'absolute', left: 0, right: 0, bottom: -3, height: 2, backgroundColor: color.accent },
});
