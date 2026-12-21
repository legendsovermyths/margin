import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import type { Color, EngineLine, MoveClass } from '@margin/core/types';
import { formatClock } from '@margin/app/lib/format';
import { Board, PromotionPicker, type BoardProps, type Key, type PromotionRole } from '../../board';
import { keyToSquare, squareOrigin } from '../../board/geometry';
import { color, font, space } from '../../design/tokens';
import { ClassGlyph } from './ClassGlyph';
import { barLabel } from './logic';
import { DURATION, EASE } from './motion';

export const STRIP_H = 36;
export const BAR_H = 20;

const EVAL_WHITE = '#d9d4c7';
const EVAL_BLACK = '#2a2c31';

export interface Promotion {
  from: Key;
  to: Key;
  color: 'white' | 'black';
}

/** The board with the move's class glyph in the corner of its square, the explore frame and the promotion picker. */
export function ReviewBoard({
  glyph,
  exploring,
  promo,
  onPromote,
  onPromoCancel,
  ...board
}: BoardProps & {
  glyph?: { square: Key; cls: MoveClass; id: string };
  exploring: boolean;
  promo?: Promotion;
  onPromote(role: PromotionRole): void;
  onPromoCancel(): void;
}) {
  const { size, orientation } = board;
  return (
    <View style={{ width: size, height: size }}>
      <Board {...board} />
      {glyph && <BoardGlyph key={glyph.id} square={glyph.square} cls={glyph.cls} size={size} white={orientation === 'white'} />}
      {exploring && <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.frame]} />}
      {promo && (
        <PromotionPicker
          dest={promo.to}
          color={promo.color}
          orientation={orientation}
          size={size}
          theme={board.theme}
          pieceSet={board.pieceSet}
          onPick={onPromote}
          onCancel={onPromoCancel}
        />
      )}
    </View>
  );
}

/** Desktop places the glyph in the square's top-right corner, 38% of a square across. */
function BoardGlyph({ square, cls, size, white }: { square: Key; cls: MoveClass; size: number; white: boolean }) {
  const sq = size / 8;
  const o = squareOrigin(keyToSquare(square), white, sq);
  const g = Math.round(sq * 0.42);
  return (
    <Animated.View
      entering={FadeIn.duration(DURATION.short).delay(120).easing(EASE)}
      pointerEvents="none"
      style={{ position: 'absolute', left: Math.min(o.x + sq * 0.62, size - g + 2), top: Math.max(o.y - sq * 0.04, -2), width: g, height: g }}
    >
      <ClassGlyph cls={cls} size={g} ring />
    </Animated.View>
  );
}

/** Name, rating, material lead and clock for one side. */
export function PlayerStrip({
  side,
  name,
  rating,
  you,
  lead,
  clock,
  active,
  height = STRIP_H,
}: {
  side: Color;
  name: string;
  rating?: number;
  you?: boolean;
  lead?: number;
  clock?: number;
  active?: boolean;
  height?: number;
}) {
  return (
    <View style={[s.strip, { height }]}>
      <View style={[s.chip, side === 'w' ? s.chipW : s.chipB]} />
      <Text style={s.name} numberOfLines={1}>
        {name}
        {rating ? <Text style={s.rating}> {rating}</Text> : null}
        {you ? <Text style={s.rating}> · you</Text> : null}
      </Text>
      {lead !== undefined && lead > 0 && <Text style={s.lead}>+{lead}</Text>}
      {clock !== undefined && <Text style={[s.clock, active && s.clockActive]}>{formatClock(clock)}</Text>}
    </View>
  );
}

/** Shown instead of the opponent's strip while a line that wasn't played is on the board. */
export function ExploreStrip({ onExit, height = STRIP_H }: { onExit(): void; height?: number }) {
  return (
    <View style={[s.strip, { height }]}>
      <Text style={s.exploring} numberOfLines={1}>
        Exploring <Text style={s.exploringRest}>· not played in the game</Text>
      </Text>
      <Pressable onPress={onExit} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back to the game" testID="explore-exit">
        <Text style={s.exit}>Exit</Text>
      </Pressable>
    </View>
  );
}

/** A thin horizontal eval bar: White's share from the left, the figure at the end. */
export function EvalBar({ win, line, orientation, height = BAR_H }: { win?: number; line?: EngineLine; orientation: 'white' | 'black'; height?: number }) {
  const w = win ?? 50;
  const share = useSharedValue(w);
  useEffect(() => {
    share.value = withTiming(w, { duration: DURATION.bar, easing: EASE });
  }, [w, share]);
  // The user's colour sits on the left, like the board's bottom edge.
  const flipped = orientation === 'black';
  const fill = useAnimatedStyle(() => ({ width: `${flipped ? 100 - share.value : share.value}%` }));
  return (
    <View style={[s.barRow, { height }]} accessibilityLabel={win === undefined ? 'No evaluation yet' : `Evaluation ${barLabel(line)}`}>
      <View style={[s.bar, { backgroundColor: flipped ? EVAL_WHITE : EVAL_BLACK }]}>
        <Animated.View style={[s.barFill, { backgroundColor: flipped ? EVAL_BLACK : EVAL_WHITE }, fill]} />
      </View>
      <Text style={s.barText}>{win === undefined ? '' : signed(line)}</Text>
    </View>
  );
}

function signed(line: EngineLine | undefined): string {
  const t = barLabel(line);
  if (!t || !line) return t;
  const whiteAhead = line.mateWhite !== undefined ? line.mateWhite > 0 : (line.cpWhite ?? 0) >= 0;
  if (t === '0.0' || line.mateWhite !== undefined) return t;
  return `${whiteAhead ? '+' : '−'}${t}`;
}

const s = StyleSheet.create({
  frame: { borderWidth: 2, borderColor: color.accent },
  strip: { height: STRIP_H, flexDirection: 'row', alignItems: 'center', gap: space(2), paddingHorizontal: space(3) },
  chip: { width: 10, height: 10, borderRadius: 2, borderWidth: StyleSheet.hairlineWidth, borderColor: color.ruleStrong },
  chipW: { backgroundColor: EVAL_WHITE },
  chipB: { backgroundColor: EVAL_BLACK },
  name: { flex: 1, fontFamily: font.sansMedium, fontSize: 14, color: color.text },
  rating: { fontFamily: font.mono, fontSize: 12, color: color.text3, fontVariant: ['tabular-nums'] },
  lead: { fontFamily: font.mono, fontSize: 12, color: color.text2, fontVariant: ['tabular-nums'] },
  clock: { fontFamily: font.mono, fontSize: 14, color: color.text3, fontVariant: ['tabular-nums'], minWidth: 52, textAlign: 'right' },
  clockActive: { color: color.text },
  exploring: { flex: 1, fontFamily: font.sansMedium, fontSize: 14, color: color.accentInk },
  exploringRest: { fontFamily: font.sans, color: color.text3 },
  exit: { fontFamily: font.sansMedium, fontSize: 14, color: color.text },
  barRow: { height: BAR_H, flexDirection: 'row', alignItems: 'center', gap: space(2), paddingHorizontal: space(3) },
  bar: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden' },
  barFill: { height: 4 },
  barText: { width: 44, textAlign: 'right', fontFamily: font.mono, fontSize: 11, color: color.text2, fontVariant: ['tabular-nums'] },
});
