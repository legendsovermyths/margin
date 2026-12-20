import { Pressable, StyleSheet, View } from 'react-native';
import { Canvas, Circle, Path } from '@shopify/react-native-skia';
import { BRUSHES, USER_BRUSHES } from './brushes';
import type { UserBrush } from './types';

// Study palette (desktop tokens.css): neutral greys, hairlines, accent only for the active state.
const INK = '#a9a69e';
const INK_DISABLED = '#5b5953';
const RULE = 'rgba(231, 229, 223, 0.14)';
const ACCENT = '#c2564f';
const ACCENT_INK = '#d9726b';

const PENCIL = 'M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5 4 20Z M13.5 7l3 3';
const CLEAR = 'M6 6l12 12 M18 6L6 18';

function Icon({ d, color }: { d: string; color: string }) {
  // 24-unit paths drawn at 18 pt with a 1.5 pt stroke.
  return (
    <Canvas style={styles.icon} pointerEvents="none">
      <Path path={d} color={color} style="stroke" strokeWidth={2} strokeCap="round" strokeJoin="round" transform={[{ scale: 0.75 }]} />
    </Canvas>
  );
}

export interface DrawToolbarProps {
  pencil: boolean;
  onPencil(on: boolean): void;
  brush: UserBrush;
  onBrush(brush: UserBrush): void;
  onClear(): void;
  /** Dims the clear button when there is nothing to clear. */
  canClear?: boolean;
}

/** Pencil toggle, four colours and clear. */
export function DrawToolbar({ pencil, onPencil, brush, onBrush, onClear, canClear = true }: DrawToolbarProps) {
  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => onPencil(!pencil)}
        style={[styles.button, pencil && styles.buttonActive]}
        accessibilityRole="button"
        accessibilityLabel="Pencil"
        accessibilityState={{ selected: pencil }}
        testID="pencil"
        hitSlop={4}
      >
        <Icon d={PENCIL} color={pencil ? ACCENT_INK : INK} />
      </Pressable>
      <View style={styles.chips}>
        {USER_BRUSHES.map((b) => {
          const active = pencil && b === brush;
          return (
            <Pressable
              key={b}
              onPress={() => {
                onBrush(b);
                if (!pencil) onPencil(true);
              }}
              style={styles.chip}
              accessibilityRole="button"
              accessibilityLabel={`${b} pencil`}
              accessibilityState={{ selected: b === brush }}
              testID={`brush-${b}`}
              hitSlop={2}
            >
              <Canvas style={styles.chipCanvas} pointerEvents="none">
                {active && <Circle cx={13} cy={13} r={10.25} color={ACCENT} style="stroke" strokeWidth={1.5} />}
                <Circle cx={13} cy={13} r={6} color={BRUSHES[b].color} opacity={pencil && b !== brush ? 0.55 : 1} />
              </Canvas>
            </Pressable>
          );
        })}
      </View>
      <Pressable
        onPress={onClear}
        disabled={!canClear}
        style={styles.button}
        accessibilityRole="button"
        accessibilityLabel="Clear drawings"
        testID="clear-drawings"
        hitSlop={4}
      >
        <Icon d={CLEAR} color={canClear ? INK : INK_DISABLED} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  button: {
    width: 36,
    height: 36,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: RULE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonActive: { borderColor: ACCENT },
  icon: { width: 18, height: 18 },
  chips: { flexDirection: 'row', gap: 2 },
  chip: { width: 26, height: 36, alignItems: 'center', justifyContent: 'center' },
  chipCanvas: { width: 26, height: 26 },
});
