import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture, type PanGestureConfig } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import { create } from 'zustand';
import { TextField } from './components';
import { color, font, radius, space } from './tokens';

// Margin's own action sheets and dialogs, in place of ActionSheetIOS and Alert.
// Call showMenu / confirm / showMessage / prompt from anywhere; <SheetHost/>,
// mounted once at the root, draws the one at the front of the queue.

export type MenuItem = { label: string; onPress(): void; destructive?: boolean };

type Request =
  | { kind: 'menu'; title?: string; message?: string; items: MenuItem[]; done(): void }
  | { kind: 'dialog'; title: string; message?: string; confirmLabel: string; destructive?: boolean; cancel: boolean; done(ok: boolean): void }
  | { kind: 'prompt'; title: string; message?: string; value?: string; placeholder?: string; confirmLabel: string; done(value: string | null): void };

const useSheets = create<{ queue: Request[] }>(() => ({ queue: [] }));

const push = (r: Request) => useSheets.setState((s) => ({ queue: [...s.queue, r] }));
const shift = () => useSheets.setState((s) => ({ queue: s.queue.slice(1) }));

/** A list of actions rising from the bottom, with a Cancel row. An item's action runs once the sheet has gone. */
export function showMenu(opts: { title?: string; message?: string; items: MenuItem[] }): void {
  push({ kind: 'menu', ...opts, done: () => {} });
}

/** Asks before doing something; resolves true for the confirm button, false for Cancel or a dismissal. */
export function confirm(opts: { title: string; message?: string; confirmLabel: string; destructive?: boolean }): Promise<boolean> {
  return new Promise((resolve) => push({ kind: 'dialog', ...opts, cancel: true, done: resolve }));
}

/** A title and message with a single OK, for errors and notices. */
export function showMessage(opts: { title: string; message?: string }): Promise<void> {
  return new Promise((resolve) => push({ kind: 'dialog', ...opts, confirmLabel: 'OK', cancel: false, done: () => resolve() }));
}

/** Asks for a line of text; resolves the trimmed text, or null when cancelled or left empty. */
export function prompt(opts: { title: string; message?: string; value?: string; placeholder?: string; confirmLabel?: string }): Promise<string | null> {
  return new Promise((resolve) => push({ kind: 'prompt', confirmLabel: 'Save', ...opts, done: resolve }));
}

const EASE_OUT = Easing.out(Easing.cubic);
const EASE_IN = Easing.in(Easing.cubic);
const IN_MS = 200;
const OUT_MS = 160;
const RISE = 32;

/** Mount once, inside SafeAreaProvider. Renders above every screen, native modals and form sheets included. */
export function SheetHost() {
  const req = useSheets((s) => s.queue[0]);
  if (!req) return null;
  return (
    <Overlay>
      <SheetView key={idOf(req)} req={req} />
    </Overlay>
  );
}

const ids = new WeakMap<Request, number>();
let nextId = 0;
function idOf(r: Request) {
  let id = ids.get(r);
  if (id === undefined) ids.set(r, (id = ++nextId));
  return id;
}

function Overlay({ children }: { children: ReactNode }) {
  const body = <GestureHandlerRootView style={StyleSheet.absoluteFill}>{children}</GestureHandlerRootView>;
  // A plain view would sit under a presented native modal; the overlay window sits above it.
  if (Platform.OS === 'ios') return <FullWindowOverlay>{body}</FullWindowOverlay>;
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent>
      {body}
    </Modal>
  );
}

function SheetView({ req }: { req: Request }) {
  const insets = useSafeAreaInsets();
  const shown = useSharedValue(0);
  const drag = useSharedValue(0);
  const closing = useRef(false);
  const [text, setText] = useState(req.kind === 'prompt' ? (req.value ?? '') : '');

  useEffect(() => {
    shown.value = withTiming(1, { duration: IN_MS, easing: EASE_OUT });
  }, [shown]);

  // Sit on the keyboard when there is one, the one already up included (which a KeyboardAvoidingView would miss).
  // Only a prompt keeps it; the other sheets put it away.
  const pad = Math.max(insets.bottom, space(3));
  const { height: windowH } = useWindowDimensions();
  const liftFor = (kb: number) => (kb > 0 ? Math.max(0, kb - pad + space(3)) : 0);
  const lift = useSharedValue(liftFor(Keyboard.isVisible() ? (Keyboard.metrics()?.height ?? 0) : 0));
  const liftRef = useRef(liftFor);
  liftRef.current = liftFor;
  useEffect(() => {
    if (req.kind !== 'prompt') Keyboard.dismiss();
    const to = (kb: number, duration = 250) => {
      lift.value = withTiming(liftRef.current(kb), { duration, easing: EASE_OUT });
    };
    const subs = [
      Keyboard.addListener('keyboardWillChangeFrame', (e) => to(Math.max(0, windowH - e.endCoordinates.screenY), e.duration)),
      Keyboard.addListener('keyboardWillHide', (e) => to(0, e.duration)),
    ];
    return () => subs.forEach((x) => x.remove());
  }, [req.kind, lift, windowH]);

  // Animate out, take the request off the queue, then act, so a follow-up sheet or a navigation lands on a clear screen.
  const close = (after: () => void) => {
    if (closing.current) return;
    closing.current = true;
    const finish = () => {
      shift();
      after();
    };
    shown.value = withTiming(0, { duration: OUT_MS, easing: EASE_IN }, (ok) => {
      if (ok) scheduleOnRN(finish);
    });
  };
  const cancel = () =>
    close(() => {
      if (req.kind === 'menu') req.done();
      else if (req.kind === 'dialog') req.done(false);
      else req.done(null);
    });
  const latest = useRef(cancel);
  latest.current = cancel;
  const dismiss = () => latest.current();

  // A menu longer than most of the screen scrolls, and then isn't dragged away: Cancel and the backdrop close it.
  const scrolls = req.kind === 'menu' && req.items.length * ROW_H > windowH * 0.6;

  const pan = usePanGesture(
    useMemo<PanGestureConfig>(
      () => ({
        enabled: !scrolls,
        activeOffsetY: 8,
        failOffsetX: [-16, 16],
        onUpdate: (e) => {
          'worklet';
          drag.value = e.translationY > 0 ? e.translationY : e.translationY / 6;
        },
        onDeactivate: (e) => {
          'worklet';
          if (e.translationY > 64 || e.velocityY > 800) scheduleOnRN(dismiss);
          else drag.value = withTiming(0, { duration: IN_MS, easing: EASE_OUT });
        },
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [scrolls],
    ),
  );

  const backdrop = useAnimatedStyle(() => ({ opacity: shown.value }));
  const dock = useAnimatedStyle(() => ({ paddingBottom: lift.value }));
  const panel = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: drag.value + (1 - shown.value) * RISE }],
  }));

  const submit = () => {
    const v = text.trim();
    if (v && req.kind === 'prompt') close(() => req.done(v));
  };
  const rows: { label: string; run(): void; destructive?: boolean; strong?: boolean; disabled?: boolean }[] =
    req.kind === 'menu'
      ? req.items.map((it) => ({ label: it.label, run: () => close(it.onPress), destructive: it.destructive }))
      : req.kind === 'dialog'
        ? [{ label: req.confirmLabel, run: () => close(() => req.done(true)), destructive: req.destructive, strong: true }]
        : [{ label: req.confirmLabel, run: () => submit(), strong: true, disabled: !text.trim() }];
  const hasCancel = req.kind !== 'dialog' || req.cancel;

  const title = req.title;
  const message = req.message;
  const isMenu = req.kind === 'menu';

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, s.backdrop, backdrop]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessible={false} testID="sheet-backdrop" />
      </Animated.View>
      <Animated.View style={[s.dock, dock]} pointerEvents="box-none">
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[s.panel, { paddingBottom: pad }, panel]}
          accessibilityViewIsModal
          onAccessibilityEscape={dismiss}
          testID="sheet"
        >
          <View style={s.grabber} />
          {(title || message) && (
            <View style={[s.head, isMenu && s.headMenu]}>
              {title ? (
                <Text style={isMenu ? s.menuTitle : s.title} accessibilityRole="header">
                  {title}
                </Text>
              ) : null}
              {message ? <Text style={s.message}>{message}</Text> : null}
            </View>
          )}
          {req.kind === 'prompt' && (
            <View style={s.field}>
              <TextField
                value={text}
                onChangeText={setText}
                placeholder={req.placeholder}
                autoFocus
                selectTextOnFocus
                returnKeyType="done"
                keyboardAppearance="dark"
                selectionColor={color.text2}
                style={s.input}
                onSubmitEditing={submit}
                accessibilityLabel={req.title}
                testID="sheet-input"
              />
            </View>
          )}
          <ScrollView style={[s.rows, { maxHeight: windowH * 0.6 }, (title || message || req.kind === 'prompt') && s.ruleTop]} scrollEnabled={scrolls} keyboardShouldPersistTaps="handled" indicatorStyle="white">
            {rows.map((r, i) => (
              <Row key={i} label={r.label} onPress={r.run} destructive={r.destructive} strong={r.strong} disabled={r.disabled} first={i === 0} />
            ))}
          </ScrollView>
          {hasCancel && (
            <View style={s.cancel}>
              <Row label="Cancel" onPress={dismiss} quiet first />
            </View>
          )}
        </Animated.View>
      </GestureDetector>
      </Animated.View>
    </View>
  );
}

function Row({
  label,
  onPress,
  destructive,
  strong,
  quiet,
  disabled,
  first,
}: {
  label: string;
  onPress(): void;
  destructive?: boolean;
  strong?: boolean;
  quiet?: boolean;
  disabled?: boolean;
  first?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [s.row, pressed && s.pressed]}
      testID={`sheet-row-${label}`}
    >
      {!first && <View style={s.sep} />}
      <Text style={[s.label, strong && s.strong, destructive && s.destructive, quiet && s.quiet, disabled && s.disabled]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const PAD = space(4);
const ROW_H = 48;

const s = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.5)' },
  dock: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  panel: {
    backgroundColor: color.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: color.ruleStrong,
  },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: color.ruleStrong, marginTop: space(2), marginBottom: space(2) },
  head: { paddingHorizontal: PAD, paddingTop: space(1), paddingBottom: space(4), gap: space(1) },
  headMenu: { paddingBottom: space(3) },
  menuTitle: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: color.text3 },
  title: { fontFamily: font.serifMedium, fontSize: 18, lineHeight: 24, color: color.text },
  message: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  field: { paddingHorizontal: PAD, paddingBottom: space(4) },
  input: { backgroundColor: color.bg },
  ruleTop: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule },
  rows: { flexGrow: 0 },
  row: { height: ROW_H, justifyContent: 'center', paddingHorizontal: PAD },
  pressed: { backgroundColor: color.raised },
  sep: { position: 'absolute', top: 0, left: PAD, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.rule },
  label: { fontFamily: font.sans, fontSize: 16, color: color.text },
  strong: { fontFamily: font.sansMedium },
  destructive: { color: color.negative },
  quiet: { color: color.text2 },
  disabled: { opacity: 0.4 },
  cancel: { marginTop: space(2), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule },
});
