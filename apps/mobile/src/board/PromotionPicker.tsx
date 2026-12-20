import { useMemo } from 'react';
import { PixelRatio, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Canvas, Picture, Skia, createPicture } from '@shopify/react-native-skia';
import { drawPiece } from './draw';
import { keyToSquare, squareOrigin } from './geometry';
import { getPieceSheet, pieceIndex, sheetCellPx } from './pieceSheet';
import type { PieceSetId } from './pieces';
import type { PieceCode } from './pieces/types';
import type { BoardTheme, Color, Key } from './types';

export type PromotionRole = 'q' | 'r' | 'b' | 'n';
const ROLES: [PromotionRole, string, string][] = [
  ['q', 'Q', 'Queen'],
  ['r', 'R', 'Rook'],
  ['b', 'B', 'Bishop'],
  ['n', 'N', 'Knight'],
];

export interface PromotionPickerProps {
  /** The promotion square; the column starts there and runs toward the centre. */
  dest: Key;
  color: Color;
  orientation: Color;
  size: number;
  theme: BoardTheme;
  pieceSet?: PieceSetId;
  onPick(role: PromotionRole): void;
  onCancel(): void;
}

/** Queen, rook, bishop and knight over the promotion file. Place it over the board, in a parent of the board's size. */
export function PromotionPicker({ dest, color, orientation, size, theme, pieceSet = 'margin', onPick, onCancel }: PromotionPickerProps) {
  const s = size / 8;
  const o = squareOrigin(keyToSquare(dest), orientation === 'white', s);
  const fromTop = o.y < size / 2;
  const top = fromTop ? o.y : o.y - 3 * s;
  // Queen sits on the promotion square, so the order flips when the column grows upward.
  const roles = fromTop ? ROLES : [...ROLES].reverse();
  const c = color === 'white' ? 'w' : 'b';

  const sheet = useMemo(() => getPieceSheet(pieceSet, sheetCellPx(s, PixelRatio.get())), [pieceSet, s]);
  const picture = useMemo(
    () =>
      createPicture(
        (canvas) => {
          const bg = Skia.Paint();
          bg.setColor(Skia.Color(theme.light));
          canvas.drawRect(Skia.XYWHRect(0, 0, s, 4 * s), bg);
          const rule = Skia.Paint();
          rule.setColor(Skia.Color('rgba(21, 22, 26, 0.14)'));
          for (let i = 1; i < 4; i++) canvas.drawRect(Skia.XYWHRect(0, i * s - 0.5, s, 1), rule);
          roles.forEach(([, code], i) => {
            const pad = s * 0.04;
            drawPiece(canvas, sheet.image, sheet.cell, pieceIndex(`${c}${code}` as PieceCode), pad, i * s + pad, s - 2 * pad, 1);
          });
        },
        { width: s, height: 4 * s },
      ),
    [roles, sheet, s, c, theme.light],
  );

  return (
    <Animated.View entering={FadeIn.duration(140)} style={[StyleSheet.absoluteFill, styles.scrim]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Cancel promotion" testID="promo-cancel" />
      <View style={[styles.column, { left: o.x, top, width: s, height: 4 * s }]}>
        <Canvas style={StyleSheet.absoluteFill}>
          <Picture picture={picture} />
        </Canvas>
        {roles.map(([role, , label], i) => (
          <Pressable
            key={role}
            onPress={() => onPick(role)}
            style={{ position: 'absolute', left: 0, top: i * s, width: s, height: s }}
            accessibilityRole="button"
            accessibilityLabel={`Promote to ${label}`}
            testID={`promo-${role}`}
          />
        ))}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: 'rgba(0, 0, 0, 0.35)' },
  column: { position: 'absolute', borderRadius: 2, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(231, 229, 223, 0.14)' },
});
