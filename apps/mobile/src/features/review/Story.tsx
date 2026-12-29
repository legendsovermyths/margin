import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PhaseAccuracy, Told } from '@margin/app/review/story';
import { capitalise, formatPct } from '@margin/app/lib/format';
import { color, font, space } from '../../design/tokens';

const TONE = { up: color.positive, down: color.negative, even: color.ruleStrong } as const;

/** What the game was about, and how it went. */
export function StoryText({ told }: { told: Told }) {
  return (
    <View style={s.story} testID="story">
      <Text style={s.headline}>{told.headline}</Text>
      <Text style={s.text}>{told.text}</Text>
    </View>
  );
}

/** Where the chapters lie along the evaluation line above it. */
export function ChapterStrip({ told, plies }: { told: Told; plies: number }) {
  if (!plies) return null;
  return (
    <View style={s.strip} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {told.story.chapters.map((c, i) => {
        const { tone } = told.chapters[i]!;
        if (tone === 'even' && c.kind === 'quiet') return null;
        return <View key={c.id} style={[s.band, { left: `${(c.from / plies) * 100}%`, width: `${((c.to - c.from) / plies) * 100}%`, backgroundColor: TONE[tone] }]} />;
      })}
    </View>
  );
}

/** The game in chapters; a tap opens the board where one happens. */
export function Chapters({ told, onOpen }: { told: Told; onOpen(at: number): void }) {
  return (
    <View testID="chapters">
      {told.chapters.map((c) => (
        <Pressable key={c.id} onPress={() => onOpen(c.at)} accessibilityRole="button" testID={`chapter-${c.id}`} style={({ pressed }) => [s.chapter, pressed && s.pressed]}>
          <View style={[s.dot, { backgroundColor: TONE[c.tone] }]} />
          <View style={s.flex}>
            <Text style={s.title}>{c.title}</Text>
            <Text style={s.detail}>{c.detail}</Text>
          </View>
          <Text style={s.chances}>{c.chances}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** What went best, what cost most, the clock, and one thing to do next time. */
export function StoryRows({ told, onOpen }: { told: Told; onOpen(at: number): void }) {
  if (!told.rows.length && !told.tip) return null;
  return (
    <View style={s.rows}>
      {told.rows.map((r) => (
        <Pressable key={r.id} disabled={r.at === undefined} onPress={() => onOpen(r.at!)} accessibilityRole={r.at === undefined ? 'text' : 'button'} testID={`story-${r.id}`} style={({ pressed }) => pressed && s.pressed}>
          <Text style={s.label}>{r.label}</Text>
          <Text style={s.rowText}>{r.text}</Text>
        </Pressable>
      ))}
      {told.tip && (
        <View testID="story-tip">
          <Text style={s.label}>Next time</Text>
          <Text style={s.rowText}>{told.tip}</Text>
        </View>
      )}
    </View>
  );
}

/** Your accuracy in each phase, beside your own average. */
export function PhaseRow({ phases }: { phases: readonly PhaseAccuracy[] }) {
  if (!phases.length) return null;
  return (
    <View style={s.phases}>
      {phases.map((p) => (
        <View key={p.phase} style={s.phase}>
          <Text style={s.detail}>{capitalise(p.phase)}</Text>
          <Text style={s.value}>{formatPct(p.value, 0)}</Text>
          <Text style={s.usual}>{p.usual !== undefined ? `you average ${formatPct(p.usual, 0)}` : 'accuracy'}</Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { backgroundColor: color.surface },
  story: { marginTop: space(4), gap: space(2) },
  headline: { fontFamily: font.serifMedium, fontSize: 21, lineHeight: 28, color: color.text },
  text: { fontFamily: font.sans, fontSize: 16, lineHeight: 24, color: color.text2 },
  strip: { height: 3, marginTop: 3 },
  band: { position: 'absolute', top: 0, height: 3, minWidth: 3, borderRadius: 1.5 },
  chapter: { flexDirection: 'row', alignItems: 'flex-start', gap: space(3), minHeight: 44, paddingVertical: space(3), borderBottomWidth: 1, borderBottomColor: color.rule },
  dot: { width: 8, height: 8, marginTop: 7, borderRadius: 4 },
  title: { fontFamily: font.sansMedium, fontSize: 16, lineHeight: 22, color: color.text },
  detail: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  chances: { fontFamily: font.mono, fontSize: 13, lineHeight: 22, color: color.text3, fontVariant: ['tabular-nums'] },
  rows: { marginTop: space(5), gap: space(4) },
  label: { fontFamily: font.sansMedium, fontSize: 14, lineHeight: 20, color: color.text },
  rowText: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
  phases: { flexDirection: 'row', gap: space(4), marginTop: space(2) },
  phase: { flex: 1 },
  value: { fontFamily: font.serif, fontSize: 30, lineHeight: 36, color: color.text, fontVariant: ['tabular-nums'] },
  usual: { fontFamily: font.sans, fontSize: 12, lineHeight: 16, color: color.text3 },
});
