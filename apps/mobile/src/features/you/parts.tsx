import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Milestone } from '@margin/core/journey/milestones';
import { formatDate } from '@margin/app/lib/format';
import { Icon } from '../../design/icons';
import { color, font, space } from '../../design/tokens';

export function Block({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <View style={p.block}>
      <View style={p.head}>
        <Text style={p.title} accessibilityRole="header">
          {title}
        </Text>
        {aside}
      </View>
      {children}
    </View>
  );
}

export function LinkRow({ label, detail, onPress, testID }: { label: string; detail?: string; onPress(): void; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" testID={testID} style={({ pressed }) => [p.link, pressed && p.pressed]}>
      <Text style={p.linkLabel}>{label}</Text>
      <Text style={p.linkDetail} numberOfLines={1}>
        {detail}
      </Text>
      <Icon name="next" color={color.text3} size={18} />
    </Pressable>
  );
}

const RESULT = { 1: 'W', 0.5: 'D', 0: 'L' } as const;

/** The last results, oldest first. */
export function Form({ form }: { form: readonly (0 | 0.5 | 1)[] }) {
  return (
    <View style={p.form} accessible accessibilityLabel={`Last ${form.length} games: ${form.map((x) => (x === 1 ? 'won' : x ? 'drawn' : 'lost')).join(', ')}`}>
      {form.map((x, i) => (
        <View key={i} style={[p.result, x === 1 && p.won]}>
          <Text style={[p.resultText, x === 1 && p.wonText]}>{RESULT[x]}</Text>
        </View>
      ))}
    </View>
  );
}

export function MilestoneRow({ m, onPress }: { m: Milestone; onPress(): void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" testID={`milestone-${m.kind}`} style={({ pressed }) => [p.milestone, pressed && p.pressed]}>
      <View style={p.milestoneHead}>
        <Text style={p.milestoneTitle}>{m.title}</Text>
        <Text style={p.quiet}>{formatDate(m.at)}</Text>
      </View>
      <Text style={p.text}>{m.text}</Text>
    </Pressable>
  );
}

export const p = StyleSheet.create({
  block: { marginTop: space(8), gap: space(3) },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space(3) },
  title: { flexShrink: 1, fontFamily: font.serifMedium, fontSize: 21, lineHeight: 28, color: color.text },
  text: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
  quiet: { fontFamily: font.sans, fontSize: 13, lineHeight: 19, color: color.text3 },
  pressed: { backgroundColor: color.surface },
  link: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space(3), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  linkLabel: { fontFamily: font.sansMedium, fontSize: 16, color: color.text },
  linkDetail: { flex: 1, fontFamily: font.sans, fontSize: 13, color: color.text3 },
  form: { flexDirection: 'row', gap: 5 },
  result: { width: 22, height: 22, borderRadius: 4, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.ruleStrong },
  won: { backgroundColor: color.text, borderColor: color.text },
  resultText: { fontFamily: font.monoMedium, fontSize: 12, lineHeight: 15, color: color.text2 },
  wonText: { color: color.bg },
  milestone: { paddingVertical: space(3), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule, gap: 2 },
  milestoneHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space(3) },
  milestoneTitle: { flexShrink: 1, fontFamily: font.serif, fontSize: 19, lineHeight: 26, color: color.text },
});
