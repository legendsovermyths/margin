import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import type { Color, MoveClass } from '@margin/core/types';
import { formatClock } from '@margin/app/lib/format';
import { Board, PromotionPicker, type BoardProps, type Key, type PromotionRole } from '../../board';
import { keyToSquare, squareOrigin } from '../../board/geometry';
import { Strip } from '../../design/BoardFrame';
import { color, font, space } from '../../design/tokens';
import { ClassGlyph } from './ClassGlyph';
import { DURATION, EASE } from './motion';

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

/** Name, rating, material lead and clock for one side, in the strip above or below the board. */
export function PlayerStrip({ side, name, rating, you, lead, clock }: { side: Color; name: string; rating?: number; you?: boolean; lead?: number; clock?: number }) {
  return (
    <Strip>
      <View style={[s.chip, side === 'w' ? s.chipW : s.chipB]} />
      <Text style={s.name} numberOfLines={1}>
        {name}
      </Text>
      {rating ? <Text style={s.rating}>{rating}</Text> : null}
      {you ? <Text style={s.you}>you</Text> : null}
      <View style={s.flex} />
      {lead !== undefined && lead > 0 && <Text style={s.lead}>+{lead}</Text>}
      {clock !== undefined && <Text style={s.clock}>{formatClock(clock)}</Text>}
    </Strip>
  );
}

/** Shown instead of the opponent's strip while a line that wasn't played is on the board. */
export function ExploreStrip({ onExit }: { onExit(): void }) {
  return (
    <Strip>
      <Text style={s.exploring} numberOfLines={1}>
        Exploring a line
      </Text>
      <View style={s.flex} />
      <Pressable onPress={onExit} hitSlop={{ top: 6, bottom: 6, left: 12, right: 12 }} accessibilityRole="button" testID="explore-exit">
        <Text style={s.exit}>Back to game</Text>
      </Pressable>
    </Strip>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  frame: { borderWidth: 2, borderColor: color.accent },
  chip: { width: 12, height: 12, borderRadius: 2, borderWidth: 1, borderColor: color.ruleStrong },
  chipW: { backgroundColor: color.text },
  chipB: { backgroundColor: '#2B2D33' },
  name: { flexShrink: 1, fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  rating: { fontFamily: font.mono, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  you: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  lead: { fontFamily: font.mono, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  clock: { marginLeft: space(1), minWidth: 44, textAlign: 'right', fontFamily: font.mono, fontSize: 15, color: color.text2, fontVariant: ['tabular-nums'] },
  exploring: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  exit: { fontFamily: font.sansMedium, fontSize: 15, color: color.text2 },
});
