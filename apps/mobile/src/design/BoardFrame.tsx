import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { FRAME, frameLayout, type Frame } from './frame';
import { Icon, type IconName } from './icons';
import { color, font, radius, space } from './tokens';

const FrameContext = createContext<Frame | null>(null);

/** Where the board column starts: the screen's edge on a phone, the margin beside a dock. */
const columnX = (f: Frame) => (f.mode === 'stack' ? 0 : f.marginX);

/** The frame of the screen being drawn; the same on every board screen. */
export function useFrame(): Frame {
  const f = useContext(FrameContext);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return useMemo(() => f ?? frameLayout({ width, height, insets }), [f, width, height, insets]);
}

export type Margin = { kind: 'eval'; /** White's winning chances, 0–100; undefined while unknown. */ win?: number; orientation: 'white' | 'black' } | { kind: 'rule' };

/**
 * A board screen: header · strip · margin and board · strip · dock · action bar.
 * The board's size and place come from `frameLayout`, so Review, Puzzles and
 * Board line up exactly. `tabBar` says whether the screen sits above the tab
 * bar (the dock then stops at it) or covers it (Review).
 */
export function BoardFrame({
  header,
  top,
  board,
  margin,
  bottom,
  dock,
  actions,
  tabBar,
  testID,
}: {
  header: ReactNode;
  top: ReactNode;
  board(size: number): ReactNode;
  margin: Margin;
  bottom: ReactNode;
  dock?: ReactNode;
  actions?: ReactNode;
  tabBar: boolean;
  testID?: string;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const f = useMemo(() => frameLayout({ width, height, insets }), [width, height, insets]);
  // Above the tab bar the navigator already keeps the home indicator clear; without one (iPhone SE) the bar keeps a little room off the edge.
  const bottomPad = tabBar ? 0 : Math.max(insets.bottom, space(2));

  const boardColumn = (
    <View>
      <View style={[s.strip, { height: FRAME.strip }]}>{top}</View>
      <View style={[s.boardRow, { height: f.board }]}>
        <View style={{ position: 'absolute', left: f.marginX - columnX(f) }}>
          <MarginRule margin={margin} height={f.board} />
        </View>
        <View style={{ position: 'absolute', left: f.boardX - columnX(f), width: f.board, height: f.board }}>{board(f.board)}</View>
      </View>
      <View style={[s.strip, { height: FRAME.strip }]}>{bottom}</View>
    </View>
  );

  return (
    <FrameContext.Provider value={f}>
      <View style={[s.root, { paddingTop: f.headerY, paddingBottom: bottomPad }]} testID={testID}>
        {f.mode === 'stack' ? (
          <>
            <View style={[s.header, { height: FRAME.header, paddingLeft: insets.left, paddingRight: insets.right }]}>{header}</View>
            {boardColumn}
            <View style={[s.dock, f.actionsBeside && s.dockRow]}>
              <View style={s.flex}>{dock}</View>
              {f.actionsBeside ? actions && <View style={s.beside}>{actions}</View> : actions}
            </View>
          </>
        ) : (
          <View style={s.side}>
            <View style={{ marginLeft: f.marginX, width: f.boardX - f.marginX + f.board }}>{boardColumn}</View>
            <View style={[s.dock, { position: 'absolute', left: f.sideX, width: f.sideWidth, top: 0, bottom: 0 }]}>
              <View style={[s.header, s.sideBar, { height: FRAME.header }]}>{header}</View>
              <View style={s.flex}>{dock}</View>
              {/* The bar's buttons line up with the column's edges. */}
              <View style={s.sideBar}>{actions}</View>
            </View>
          </View>
        )}
      </View>
    </FrameContext.Provider>
  );
}

/** The margin left of the board: the evaluation (White from White's side), or a plain oxblood rule. */
export function MarginRule({ margin, height }: { margin: Margin; height: number }) {
  const target = margin.kind === 'eval' ? (margin.win ?? 50) : 50;
  const share = useSharedValue(target);
  useEffect(() => {
    share.value = withTiming(target, { duration: 400, easing: Easing.out(Easing.cubic) });
  }, [target, share]);
  const whiteTop = margin.kind === 'eval' && margin.orientation === 'black';
  const fill = useAnimatedStyle(() => ({ height: (share.value / 100) * height }));
  const tick = useAnimatedStyle(() => {
    const h = (share.value / 100) * height;
    return { top: whiteTop ? h - 1 : height - h - 1 };
  });
  if (margin.kind === 'rule') return <View style={[s.rule, { height }]} />;
  return (
    <View style={[s.track, { height }]} accessibilityLabel={margin.win === undefined ? 'Evaluation' : `White's chances ${Math.round(margin.win)} percent`}>
      <Animated.View style={[s.fill, whiteTop ? s.fromTop : s.fromBottom, fill]} />
      {margin.win !== undefined && <Animated.View style={[s.tick, tick]} />}
    </View>
  );
}

/** The row above or below the board: aligned with the board's left edge. */
export function Strip({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const f = useFrame();
  const left = f.boardX - columnX(f) + space(1) + 2;
  return <View style={[s.stripRow, { paddingLeft: left, paddingRight: f.mode === 'stack' ? space(4) : 0 }, style]}>{children}</View>;
}

/** The header row: a back button or a title on the left, icon buttons on the right. */
export function FrameHeader({ left, title, children }: { left?: ReactNode; title?: string; children?: ReactNode }) {
  return (
    <View style={s.headerRow}>
      {left}
      {title !== undefined && <Text style={[s.title, !left && s.titlePad]} numberOfLines={1}>{title}</Text>}
      <View style={s.flex} />
      {children}
    </View>
  );
}

export function HeaderButton({ icon, label, onPress, testID, children }: { icon?: IconName; label: string; onPress(): void; testID?: string; children?: ReactNode }) {
  return (
    <Pressable onPress={onPress} hitSlop={4} accessibilityRole="button" accessibilityLabel={label} testID={testID} style={({ pressed }) => [s.headerButton, pressed && s.pressed]}>
      {children ?? (icon && <Icon name={icon} color={color.text2} size={22} />)}
    </Pressable>
  );
}

/** The bar at the bottom of the dock: one primary action, with icon or secondary buttons either side. */
export function ActionBar({ children }: { children: ReactNode }) {
  return <View style={s.bar}>{children}</View>;
}

export function BarButton({
  label,
  icon,
  onPress,
  kind = 'secondary',
  disabled,
  grow,
  testID,
}: {
  label: string;
  icon?: IconName;
  onPress(): void;
  /** primary: the screen's main action; secondary: on a surface; quiet: text only. */
  kind?: 'primary' | 'secondary' | 'quiet';
  disabled?: boolean;
  /** Takes the free width (text buttons); icon-only buttons are square. */
  grow?: boolean;
  testID?: string;
}) {
  const iconOnly = !!icon && !grow && kind !== 'primary';
  const ink = kind === 'primary' ? color.onPrimary : kind === 'quiet' ? color.text2 : color.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      testID={testID}
      style={({ pressed }) => [s.barButton, iconOnly ? s.square : s.grow, s[kind], pressed && !disabled && s.barPressed, disabled && s.disabled]}
    >
      {icon && <Icon name={icon} color={ink} size={iconOnly ? 24 : 20} />}
      {!iconOnly && <Text style={[s.barText, { color: ink }]}>{label}</Text>}
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  header: { justifyContent: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', height: FRAME.header, paddingHorizontal: space(1) },
  title: { fontFamily: font.serifMedium, fontSize: 24, color: color.text, flexShrink: 1 },
  titlePad: { paddingLeft: space(4) },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  pressed: { backgroundColor: color.surface },
  strip: { justifyContent: 'center' },
  stripRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), height: FRAME.strip },
  boardRow: { position: 'relative' },
  side: { flex: 1, flexDirection: 'row' },
  dock: { flex: 1 },
  dockRow: { flexDirection: 'row' },
  beside: { width: FRAME.wideActions, justifyContent: 'flex-end' },
  sideBar: { marginHorizontal: -space(3) },
  track: { width: FRAME.marginWidth, backgroundColor: '#2B2D33', borderRadius: 1, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, width: FRAME.marginWidth, backgroundColor: color.text },
  fromTop: { top: 0 },
  fromBottom: { bottom: 0 },
  tick: { position: 'absolute', left: 0, width: FRAME.marginWidth, height: 2, backgroundColor: color.accent },
  rule: { width: 2, marginLeft: 2, backgroundColor: color.accent },
  bar: { height: FRAME.actionBar, flexDirection: 'row', alignItems: 'center', gap: space(2), paddingHorizontal: space(3) },
  barButton: { height: 48, borderRadius: radius.sheet, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space(2) },
  square: { width: 48 },
  grow: { flex: 1, paddingHorizontal: space(3) },
  primary: { backgroundColor: color.primary },
  secondary: { backgroundColor: color.surface },
  quiet: {},
  barPressed: { opacity: 0.8 },
  disabled: { opacity: 0.4 },
  barText: { fontFamily: font.sansMedium, fontSize: 16 },
});
