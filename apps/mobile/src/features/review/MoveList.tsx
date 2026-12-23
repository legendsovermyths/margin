import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import type { MoveClass, Ply } from '@margin/core/types';
import { isError } from '@margin/core/classify/classify';
import { moveLabel } from '@margin/app/lib/format';
import { Fade } from '../../design/Fade';
import { FRAME } from '../../design/frame';
import { color, font, space } from '../../design/tokens';
import { ClassGlyph } from './ClassGlyph';

const FADE = 18;

/**
 * The game's moves as one scrolling line in the header: the current move
 * underlined and kept centred, errors marked. Tap a move to go to it, press
 * and hold for its menu. While a line is explored, the move it branches from
 * keeps a quiet underline.
 */
export const MoveList = memo(function MoveList({
  plies,
  classes,
  checking,
  marks,
  cursor,
  branched,
  onJump,
  onHold,
}: {
  plies: Ply[];
  classes?: MoveClass[];
  /** Plies whose grade is still being checked. */
  checking?: ReadonlySet<number>;
  /** Finer points and good finds, by ply. */
  marks?: readonly ('finer' | 'credit' | undefined)[];
  cursor: number;
  branched: boolean;
  onJump(i: number): void;
  onHold?(i: number): void;
}) {
  const ref = useRef<ScrollViewInstance>(null);
  const layouts = useRef<{ x: number; w: number }[]>([]);
  const [width, setWidth] = useState(0);
  const centre = (animated: boolean) => {
    const l = cursor > 0 ? layouts.current[cursor - 1] : undefined;
    if (!width) return;
    ref.current?.scrollTo({ x: l ? Math.max(0, l.x + l.w / 2 - width / 2) : 0, animated });
  };
  const centreRef = useRef(centre);
  centreRef.current = centre;
  useEffect(() => centreRef.current(true), [cursor, width]);
  return (
    <View style={s.wrap} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.content} testID="move-list">
        {plies.map((p, i) => {
          const cls = classes?.[i];
          const on = cursor === i + 1;
          return (
            <Pressable
              key={i}
              onPress={() => onJump(i + 1)}
              onLongPress={onHold ? () => onHold(i + 1) : undefined}
              onLayout={(e) => {
                layouts.current[i] = { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width };
                if (on) centreRef.current(false);
              }}
              style={s.item}
              accessibilityRole="button"
              accessibilityLabel={`${moveLabel(p.moveNumber, p.color)} ${p.san}${checking?.has(i) ? ', still being checked' : marks?.[i] === 'finer' ? ', finer point' : marks?.[i] === 'credit' ? ', good find for your level' : ''}`}
              accessibilityState={{ selected: on }}
            >
              {(p.color === 'w' || i === 0) && <Text style={s.num}>{moveLabel(p.moveNumber, p.color)}</Text>}
              <View style={s.move}>
                <Text style={[s.san, on && s.sanOn]}>{p.san}</Text>
                {checking?.has(i) ? <View style={s.checking} /> : cls && isError(cls) ? <ClassGlyph cls={cls} size={12} /> : marks?.[i] === 'finer' ? <View style={s.finer} /> : marks?.[i] === 'credit' ? <Text style={s.credit}>+</Text> : null}
                {on && <View style={[s.underline, branched && s.underlineQuiet]} />}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      <Fade side="left" size={FADE} />
      <Fade side="right" size={FADE} />
    </View>
  );
});

const s = StyleSheet.create({
  wrap: { flex: 1, height: FRAME.header },
  content: { alignItems: 'center', paddingHorizontal: space(2) },
  item: { flexDirection: 'row', alignItems: 'center', height: FRAME.header, paddingHorizontal: 6 },
  num: { fontFamily: font.mono, fontSize: 15, color: color.text3, fontVariant: ['tabular-nums'], marginRight: 6 },
  move: { flexDirection: 'row', alignItems: 'center', gap: space(1), height: FRAME.header },
  san: { fontFamily: font.mono, fontSize: 15, color: color.text2 },
  sanOn: { color: color.text },
  finer: { width: 4, height: 4, borderRadius: 2, backgroundColor: color.text3 },
  credit: { fontFamily: font.mono, fontSize: 13, color: color.text2 },
  checking: { width: 6, height: 6, borderRadius: 3, borderWidth: 1, borderColor: color.text3 },
  underline: { position: 'absolute', left: 0, right: 0, bottom: 8, height: 2, backgroundColor: color.accent },
  underlineQuiet: { backgroundColor: color.text3 },
});
