import { memo } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import type { MoveClass } from '@margin/core/types';
import { CLASS_COLOR, CLASS_LABEL, CLASS_MARK, GLYPH_INK } from './glyphs';

/** The move-class disc with its mark, as on the desktop. `ring` draws the soft shadow used on the board. */
export const ClassGlyph = memo(function ClassGlyph({ cls, size = 16, ring = false }: { cls: MoveClass; size?: number; ring?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox={ring ? '-0.6 -0.6 17.2 17.2' : '0 0 16 16'} accessibilityLabel={CLASS_LABEL[cls]}>
      {ring && <Circle cx={8} cy={8} r={8.6} fill="rgba(0,0,0,0.25)" />}
      <Circle cx={8} cy={8} r={8} fill={CLASS_COLOR[cls]} />
      {CLASS_MARK[cls].map((p, i) =>
        'dot' in p ? (
          <Circle key={i} cx={p.dot[0]} cy={p.dot[1]} r={0.9} fill={GLYPH_INK} />
        ) : 'fill' in p ? (
          <Path key={i} d={p.fill} fill={GLYPH_INK} />
        ) : (
          <Path key={i} d={p.stroke} stroke={GLYPH_INK} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        ),
      )}
    </Svg>
  );
});
