import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import type { MoveClass, Ply } from '@margin/core/types';
import { Icon, type IconName } from '../../design/icons';
import { color, font, space } from '../../design/tokens';
import { ClassGlyph } from './ClassGlyph';
import { MARGIN_CLASSES } from './glyphs';

export const MOVE_STRIP_H = 44;
export const CONTROLS_H = 48;

/** The game's moves in one scrolling line; the current one is underlined and kept in view. */
export const MoveStrip = memo(function MoveStrip({
  plies,
  classes,
  cursor,
  branched,
  onJump,
  height = MOVE_STRIP_H,
}: {
  plies: Ply[];
  classes?: MoveClass[];
  cursor: number;
  branched: boolean;
  onJump(i: number): void;
  height?: number;
}) {
  const ref = useRef<ScrollViewInstance>(null);
  const layouts = useRef<{ x: number; w: number }[]>([]);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const l = cursor > 0 ? layouts.current[cursor - 1] : { x: 0, w: 0 };
    if (!l || !width) return;
    ref.current?.scrollTo({ x: Math.max(0, l.x + l.w / 2 - width / 2), animated: true });
  }, [cursor, width]);
  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[s.strip, { height }]}
      contentContainerStyle={s.content}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
    >
      {plies.map((p, i) => {
        const cls = classes?.[i];
        const on = cursor === i + 1;
        return (
          <Pressable
            key={i}
            onPress={() => onJump(i + 1)}
            onLayout={(e) => {
              layouts.current[i] = { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width };
              if (on && width) ref.current?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x + e.nativeEvent.layout.width / 2 - width / 2), animated: false });
            }}
            style={[s.item, { height }]}
            accessibilityRole="button"
            accessibilityLabel={`${p.moveNumber}${p.color === 'w' ? '.' : '…'} ${p.san}`}
            accessibilityState={{ selected: on }}
            hitSlop={{ top: 4, bottom: 4 }}
          >
            {(p.color === 'w' || i === 0) && <Text style={s.num}>{p.color === 'w' ? `${p.moveNumber}.` : `${p.moveNumber}…`}</Text>}
            <View style={[s.move, on && (branched ? s.branch : s.current)]}>
              <Text style={[s.san, on && s.sanOn]}>{p.san}</Text>
              {cls && MARGIN_CLASSES.has(cls) && <ClassGlyph cls={cls} size={12} />}
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
});

function IconButton({ name, label, onPress, disabled, active, testID }: { name: IconName; label: string; onPress(): void; disabled?: boolean; active?: boolean; testID?: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [s.icon, pressed && s.iconPressed, disabled && s.iconDisabled]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: active }}
      testID={testID}
    >
      <Icon name={name} color={active ? color.accentInk : color.text2} size={22} />
    </Pressable>
  );
}

export function ControlBar({
  canBack,
  canForward,
  onFirst,
  onPrev,
  onNext,
  onLast,
  onFlip,
  pencil,
  onPencil,
  idea,
  canIdea,
  onIdea,
  onMore,
  height = CONTROLS_H,
}: {
  canBack: boolean;
  canForward: boolean;
  onFirst(): void;
  onPrev(): void;
  onNext(): void;
  onLast(): void;
  onFlip(): void;
  pencil: boolean;
  onPencil(): void;
  idea: boolean;
  canIdea: boolean;
  onIdea(): void;
  onMore(): void;
  height?: number;
}) {
  return (
    <View style={[s.bar, { height }]}>
      <IconButton name="first" label="First move" onPress={onFirst} disabled={!canBack} testID="first" />
      <IconButton name="prev" label="Previous move" onPress={onPrev} disabled={!canBack} testID="prev" />
      <IconButton name="next" label="Next move" onPress={onNext} disabled={!canForward} testID="next" />
      <IconButton name="last" label="Last move" onPress={onLast} disabled={!canForward} testID="last" />
      <View style={s.gap} />
      <IconButton name="flip" label="Flip board" onPress={onFlip} testID="flip" />
      <IconButton name="pencil" label="Draw on the board" onPress={onPencil} active={pencil} testID="pencil-toggle" />
      <IconButton name="idea" label={idea ? 'Hide idea' : 'Show idea'} onPress={onIdea} disabled={!canIdea} active={idea} testID="idea" />
      <IconButton name="more" label="More" onPress={onMore} testID="more" />
    </View>
  );
}

const s = StyleSheet.create({
  strip: { height: MOVE_STRIP_H, flexGrow: 0 },
  content: { alignItems: 'center', paddingHorizontal: space(3), gap: space(1) },
  item: { flexDirection: 'row', alignItems: 'center', height: MOVE_STRIP_H },
  num: { fontFamily: font.mono, fontSize: 12, color: color.text3, fontVariant: ['tabular-nums'], marginLeft: space(1), marginRight: 2 },
  move: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 28,
    paddingHorizontal: space(1),
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  current: { borderBottomColor: color.accent },
  branch: { borderBottomColor: color.text3 },
  san: { fontFamily: font.mono, fontSize: 14, color: color.text2 },
  sanOn: { color: color.text },
  bar: {
    height: CONTROLS_H,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space(1),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.rule,
  },
  gap: { flex: 1 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  iconPressed: { backgroundColor: 'rgba(231,229,223,0.06)' },
  iconDisabled: { opacity: 0.35 },
});
