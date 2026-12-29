import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { STYLE_NEEDS, type Trait } from '@margin/core/play/traits';
import type { TimeClass } from '@margin/core/types';
import { howYouPlay } from '@margin/app/journey/journey';
import { className } from '@margin/app/journey/words';
import { formatDate } from '@margin/app/lib/format';
import { Choice, Empty } from '../../design/components';
import { Columns, usePage } from '../../design/Page';
import { color, font, space } from '../../design/tokens';
import type { RootStackParams } from '../../navigation/types';
import { Block, p } from './parts';
import { useJourney, type JourneyData } from './useJourney';

/** Your style in numbers, each next to players at your level. Only what chance would rarely do is called a trait. */
export function HowYouPlayScreen() {
  const data = useJourney();
  const { page } = usePage();
  const [picked, setPicked] = useState<TimeClass>();
  const speed = picked ?? data?.journey.main;
  const style = useMemo(() => (data && speed ? howYouPlay(data.games, data.summaries, speed) : undefined), [data, speed]);
  if (!data) return <View style={s.root} />;
  const strong = style?.traits.filter((t) => t.text) ?? [];
  const usual = style?.traits.filter((t) => t.verdict === 'usual') ?? [];
  const few = style?.traits.filter((t) => t.verdict === 'few') ?? [];
  return (
    <ScrollView style={s.root} contentContainerStyle={s.body} testID="how-you-play">
      <View style={page}>
        {data.journey.classes.length > 1 && speed && <Choice label="Speed" value={speed} onChange={setPicked} items={data.journey.classes.map((c) => ({ id: c, label: className(c) }))} />}
        {!style ? (
          <Empty title={`Review ${STYLE_NEEDS} games to see how you play`}>One game says little about a style. Ten begin to.</Empty>
        ) : (
          <>
            <Text style={s.headline} testID="style-headline">
              {style.headline}
            </Text>
            <Text style={p.quiet}>From your last {style.games} reviewed {speed} games{style.compared ? ', next to Lichess players at your level' : ''}.</Text>
            <Columns
              left={
                style.compared ? (
                  <Block title={strong.length ? 'What stands out' : 'Nothing stands out yet'}>
                    {strong.length ? strong.map((t) => <TraitCard key={t.id} t={t} data={data} />) : <Text style={p.text}>A figure is called a trait once it is further from your level than chance would explain.</Text>}
                  </Block>
                ) : (
                  <Lines title="Your figures" traits={few} />
                )
              }
              right={
                <>
                  <Lines title="Like others at your level" traits={usual} />
                  {style.compared && <Lines title="Too few games to compare" traits={few} />}
                </>
              }
            />
          </>
        )}
      </View>
    </ScrollView>
  );
}

function Lines({ title, traits }: { title: string; traits: readonly Trait[] }) {
  if (!traits.length) return null;
  return (
    <Block title={title}>
      <View>
        {traits.map((t) => (
          <TraitLine key={t.id} t={t} />
        ))}
      </View>
    </Block>
  );
}

function TraitCard({ t, data }: { t: Trait; data: JourneyData }) {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const games = t.examples.flatMap((id) => data.games.find((g) => g.id === id) ?? []);
  return (
    <View style={s.card} testID={`trait-${t.id}`}>
      <Text style={s.traitText}>{t.text}</Text>
      <View style={s.compare}>
        <View style={s.side}>
          <Text style={s.value}>{t.value}</Text>
          <Text style={p.quiet}>you</Text>
        </View>
        <View style={s.side}>
          <Text style={[s.value, s.theirs]}>{t.peers}</Text>
          <Text style={p.quiet}>your level</Text>
        </View>
      </View>
      <Text style={p.quiet}>{basis(t)}</Text>
      {games.map((g) => (
        <Pressable key={g.id} accessibilityRole="button" onPress={() => nav.navigate('Summary', { gameId: g.id })} style={({ pressed }) => [s.example, pressed && p.pressed]}>
          <Text style={p.text} numberOfLines={1}>
            Against {(g.myColor === 'w' ? g.black : g.white).name}
          </Text>
          <Text style={p.quiet}>{formatDate(g.playedAt)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const basis = (t: Trait) => t.basis.charAt(0).toUpperCase() + t.basis.slice(1);

function TraitLine({ t }: { t: Trait }) {
  return (
    <View style={s.line}>
      <View style={s.lineMain}>
        <Text style={s.lineLabel}>{t.label}</Text>
        <Text style={p.quiet}>{basis(t)}</Text>
      </View>
      <View style={s.lineSide}>
        <Text style={s.lineValue}>{t.value}</Text>
        {t.peers && <Text style={p.quiet}>{t.peers}</Text>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space(5), paddingTop: space(3), paddingBottom: space(16) },
  headline: { marginTop: space(4), marginBottom: space(2), maxWidth: 640, fontFamily: font.serif, fontSize: 26, lineHeight: 34, color: color.text },
  card: { gap: space(3), paddingBottom: space(5), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  traitText: { fontFamily: font.serif, fontSize: 19, lineHeight: 26, color: color.text },
  compare: { flexDirection: 'row', gap: space(8) },
  side: { gap: 1 },
  value: { fontFamily: font.serif, fontSize: 28, lineHeight: 34, color: color.text, fontVariant: ['tabular-nums'] },
  theirs: { color: color.text3 },
  example: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space(3) },
  line: { flexDirection: 'row', gap: space(4), paddingVertical: space(3), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  lineMain: { flex: 1, gap: 1 },
  lineLabel: { fontFamily: font.sansMedium, fontSize: 16, lineHeight: 22, color: color.text },
  lineSide: { alignItems: 'flex-end' },
  lineValue: { fontFamily: font.mono, fontSize: 15, lineHeight: 22, color: color.text, fontVariant: ['tabular-nums'] },
});
