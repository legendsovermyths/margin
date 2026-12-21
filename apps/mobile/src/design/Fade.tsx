import { useId } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { color as tokens } from './tokens';

type Side = 'left' | 'right' | 'top' | 'bottom';

const VECTOR: Record<Side, { x1: number; y1: number; x2: number; y2: number }> = {
  // From the edge (opaque) inwards (clear).
  left: { x1: 0, y1: 0, x2: 1, y2: 0 },
  right: { x1: 1, y1: 0, x2: 0, y2: 0 },
  top: { x1: 0, y1: 0, x2: 0, y2: 1 },
  bottom: { x1: 0, y1: 1, x2: 0, y2: 0 },
};

/**
 * The soft edge where scrolling content runs under the screen: the
 * background colour fading out over `size` points from one side. `solid`
 * is how much of it, from the edge, stays fully opaque (0–1).
 */
export function Fade({ side, size, solid = 0, color = tokens.bg, style }: { side: Side; size: number; solid?: number; color?: string; style?: ViewStyle }) {
  const id = useId().replace(/:/g, '');
  const v = VECTOR[side];
  const place: ViewStyle = side === 'left' || side === 'right' ? { top: 0, bottom: 0, [side]: 0, width: size } : { left: 0, right: 0, [side]: 0, height: size };
  return (
    <View pointerEvents="none" style={[s.fade, place, style]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1={v.x1} y1={v.y1} x2={v.x2} y2={v.y2}>
            {[0, solid, 1].map((offset, i) => (
              <Stop key={i} offset={offset} stopColor={color} stopOpacity={i < 2 ? 1 : 0} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const s = StyleSheet.create({ fade: { position: 'absolute' } });
