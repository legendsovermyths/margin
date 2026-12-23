import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { color, font, space } from '../../design/tokens';

/** A check mark in the style of design/icons.tsx (24-unit grid, 1.75 stroke, round caps). */
export function CheckIcon({ color: c, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 12.5l4.5 4.5L19 7.5" stroke={c} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function Label({ children }: { children: ReactNode }) {
  return <Text style={s.label}>{children}</Text>;
}

/** One of several text options that can each be on: quiet text, on in the primary text colour with a hairline under it. */
export function Toggle({ label, count, on, onPress, testID }: { label: string; count?: string; on: boolean; onPress(): void; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={onPress} hitSlop={6} style={[s.toggle, on && s.toggleOn]}>
      <Text style={[s.toggleText, on && s.toggleTextOn]}>
        {label}
        {count ? <Text style={s.count}> {count}</Text> : null}
      </Text>
    </Pressable>
  );
}

/** A row in a single-choice list: label, a quiet figure, and a check on the chosen row. */
export function OptionRow({ label, about, detail, on, onPress, children, testID }: { label: string; /** What it is, under the label. */ about?: string; detail?: string; on: boolean; onPress(): void; children?: ReactNode; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={onPress} style={({ pressed }) => [s.option, pressed && s.pressed]}>
      <View style={s.optionMain}>
        <View style={s.grow}>
          <Text style={[s.optionLabel, on && s.optionLabelOn]}>{label}</Text>
          {about ? <Text style={s.optionAbout}>{about}</Text> : null}
        </View>
        {detail ? <Text style={s.optionDetail}>{detail}</Text> : null}
        <View style={s.check}>{on ? <CheckIcon color={color.text} /> : null}</View>
      </View>
      {children}
    </Pressable>
  );
}

export function SwitchRow({ label, hint, value, onChange, testID }: { label: string; hint?: string; value: boolean; onChange(v: boolean): void; testID?: string }) {
  return (
    <View style={s.switchRow}>
      <View style={s.grow}>
        <Text style={s.switchLabel}>{label}</Text>
        {hint ? <Text style={s.hint}>{hint}</Text> : null}
      </View>
      <Switch testID={testID} value={value} onValueChange={onChange} trackColor={{ true: color.text2, false: color.raised }} thumbColor={color.text} />
    </View>
  );
}

const s = StyleSheet.create({
  label: { fontFamily: font.sansMedium, fontSize: 13, color: color.text3 },
  toggle: { paddingVertical: space(1), borderBottomWidth: 1, borderBottomColor: 'transparent' },
  toggleOn: { borderBottomColor: color.text },
  toggleText: { fontFamily: font.sansMedium, fontSize: 14, color: color.text3 },
  toggleTextOn: { color: color.text },
  count: { fontFamily: font.mono, fontSize: 12, color: color.text3, fontVariant: ['tabular-nums'] },
  option: { minHeight: 48, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule, paddingVertical: space(2) },
  pressed: { backgroundColor: color.surface },
  optionMain: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  optionLabel: { fontFamily: font.sansMedium, fontSize: 15, color: color.text2 },
  optionLabelOn: { color: color.text },
  optionAbout: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  optionDetail: { fontFamily: font.mono, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  check: { width: 18, alignItems: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 44 },
  grow: { flex: 1, gap: 2 },
  switchLabel: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  hint: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
});
