import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { color, font, radius, space } from './tokens';

export function Button({
  label,
  onPress,
  disabled,
  variant = 'plain',
  style,
  testID,
}: {
  label: string;
  onPress(): void;
  disabled?: boolean;
  variant?: 'plain' | 'primary' | 'quiet' | 'danger';
  style?: ViewStyle;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.button, s[variant], pressed && !disabled && s.pressed, disabled && s.disabled, style]}
    >
      <Text style={[s.buttonText, variant === 'primary' && s.primaryText, variant === 'danger' && s.dangerText]}>{label}</Text>
    </Pressable>
  );
}

export function TextField(props: TextInputProps & { mono?: boolean }) {
  const { mono, style, ...rest } = props;
  return <TextInput placeholderTextColor={color.text3} {...rest} style={[s.field, mono && s.mono, style]} />;
}

/** A row of text options, one selected: quiet text, the selection in the primary text colour with a hairline under it. */
export function Choice<T extends string>({ value, items, onChange, label }: { value: T; items: { id: NoInfer<T>; label: string }[]; onChange(v: NoInfer<T>): void; label?: string }) {
  return (
    <View style={s.choice} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {items.map((it) => {
        const on = it.id === value;
        return (
          <Pressable key={it.id} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => onChange(it.id)} style={[s.choiceItem, on && s.choiceOn]} hitSlop={6}>
            <Text style={[s.choiceText, on && s.choiceTextOn]}>{it.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={s.empty}>
      <Text style={s.emptyTitle}>{title}</Text>
      {children ? <Text style={s.emptyText}>{children}</Text> : null}
    </View>
  );
}

export function Rule({ style }: { style?: ViewStyle }) {
  return <View style={[s.rule, style]} />;
}

const s = StyleSheet.create({
  button: {
    height: 44,
    paddingHorizontal: space(4),
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.ruleStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plain: {},
  primary: { backgroundColor: color.primary, borderColor: color.primary },
  quiet: { borderColor: 'transparent', paddingHorizontal: space(2) },
  danger: { borderColor: color.accent },
  pressed: { backgroundColor: 'rgba(231,229,223,0.06)' },
  disabled: { opacity: 0.4 },
  buttonText: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  primaryText: { color: color.onPrimary },
  dangerText: { color: color.accentInk },
  field: {
    height: 44,
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.ruleStrong,
    backgroundColor: color.surface,
    paddingHorizontal: space(3),
    color: color.text,
    fontFamily: font.sans,
    fontSize: 16,
  },
  mono: { fontFamily: font.mono },
  choice: { flexDirection: 'row', gap: space(4), flexWrap: 'wrap' },
  choiceItem: { paddingVertical: space(1), borderBottomWidth: 1, borderBottomColor: 'transparent' },
  choiceOn: { borderBottomColor: color.text },
  choiceText: { fontFamily: font.sansMedium, fontSize: 14, color: color.text3 },
  choiceTextOn: { color: color.text },
  empty: { paddingHorizontal: space(6), paddingVertical: space(12), gap: space(2) },
  emptyTitle: { fontFamily: font.serifMedium, fontSize: 20, color: color.text },
  emptyText: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.rule },
});
