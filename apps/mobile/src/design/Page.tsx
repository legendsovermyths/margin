import type { ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions, type ViewStyle } from 'react-native';
import { space } from './tokens';

/** From this width two columns are each still wide enough to read: an iPad on its side, and the large one upright. */
const TWO_FROM = 900;
export const ONE_MAX = 680;
const TWO_MAX = 1120;

/** From this width a page title needs air above it: the status bar is a thin strip there. */
const TABLET_FROM = 600;

/** A list or a form that keeps to a readable width in the middle of a wide window. */
export const oneColumn: ViewStyle = { width: '100%', maxWidth: ONE_MAX, alignSelf: 'center' };

/** How a page of text is laid out in this window. `top` is the space above its title. */
export function usePage(): { two: boolean; tablet: boolean; top: number; page: ViewStyle } {
  const { width } = useWindowDimensions();
  const two = width >= TWO_FROM;
  const tablet = width >= TABLET_FROM;
  return { two, tablet, top: tablet ? space(6) : space(2), page: two ? { ...oneColumn, maxWidth: TWO_MAX } : oneColumn };
}

/**
 * Two halves of a page: side by side where there is room, else one after the
 * other. The views stay the same, so turning an iPad doesn't start them over.
 */
export function Columns({ left, right, wideLeft, gap }: { left: ReactNode; right: ReactNode; /** The left half has the picture and takes a little more. */ wideLeft?: boolean; /** Space between the halves when one follows the other. */ gap?: number }) {
  const { two } = usePage();
  return (
    <View style={two ? s.row : { gap }}>
      <View style={two && (wideLeft ? s.wide : s.half)}>{left}</View>
      <View style={two && s.half}>{right}</View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space(14) },
  half: { flex: 1, minWidth: 0 },
  wide: { flex: 1.15, minWidth: 0 },
});
