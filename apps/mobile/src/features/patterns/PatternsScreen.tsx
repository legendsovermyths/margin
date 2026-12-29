import { useMemo, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { openingRecords, patternsOf, recordText, type Pattern } from '@margin/core/patterns/patterns';
import type { EnginePreset, Game } from '@margin/core/types';
import { formatDate, formatPct } from '@margin/app/lib/format';
import { useAnalysis } from '../../analysis/manager';
import { useStoreQuery } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import { shouldRefresh } from '@margin/app/analysis/outdated';
import { Button, Empty } from '../../design/components';
import { Columns, usePage } from '../../design/Page';
import { color, font, space } from '../../design/tokens';
import type { RootStackParams } from '../../navigation/types';

const EXAMPLES = 3;
const TREND = { less: ' · less often lately', more: ' · more often lately' };

/** What keeps coming back across your reviewed games (the desktop's Patterns screen). */
export function PatternsScreen() {
  const summaries = useStoreQuery((s) => s.summaries(), [], ['game_summary']);
  const answers = useStoreQuery(async (s) => (await s.allAttempts()).filter((a) => a.source === 'games').map((a) => a.because), [], ['puzzle_attempts']);
  const games = useStoreQuery(async (s) => new Map((await s.allGames()).map((g) => [g.id, g])), [], ['games']);
  const enqueue = useAnalysis((s) => s.enqueue);
  const queued = useAnalysis((s) => s.queue.length + (s.currentId ? 1 : 0));
  const preset = useSettings((x) => (x.values.enginePreset as EnginePreset | undefined) ?? 'fast');
  const p = useMemo(() => patternsOf(summaries ?? [], answers ?? []), [summaries, answers]);
  const openings = useMemo(() => openingRecords(summaries ?? []), [summaries]);
  const { page } = usePage();
  if (!summaries || !games) return <View style={s.root} />;
  const missing = p.needed - p.games;
  // A deeper review from another device is left for that device: redoing it here would replace it with a shallower one.
  const mine = p.outdated.filter((id) => shouldRefresh(games.get(id) ?? {}, ['summary'], preset));
  const others = p.outdated.length - mine.length;

  return (
    <ScrollView style={s.root} contentContainerStyle={s.body} testID="patterns">
      <View style={page}>
      {missing <= 0 && <Text style={s.quiet}>From your last {p.games} reviewed games</Text>}
      {p.outdated.length > 0 && (
        <View style={s.update}>
          <Text style={s.text}>
            {p.outdated.length === 1 ? 'One review was' : `${p.outdated.length} reviews were`} made by an older version. Update to grade all your games by the same rules, so they can be compared.
            {others ? ` ${others} of them ${others === 1 ? 'was' : 'were'} made at another depth, so ${others === 1 ? 'it’s' : 'they’re'} best updated on the device that made ${others === 1 ? 'it' : 'them'}.` : ''}
            {queued ? ` ${queued} in progress.` : ''}
          </Text>
          {!queued && mine.length > 0 && <Button label={mine.length === 1 ? 'Update one' : `Update ${mine.length}`} onPress={() => enqueue(mine)} />}
        </View>
      )}
      {missing > 0 ? (
        <Empty title={`Review ${missing} more ${missing === 1 ? 'game' : 'games'} to see what keeps coming back`}>
          {`A pattern needs at least ${p.needed} of your own games, so one bad day doesn’t count as a habit.`}
        </Empty>
      ) : (
        <Columns
          left={
            <>
              <Block title="What costs you the most">
                {p.costs.length ? <PatternList items={p.costs} games={games} /> : <Text style={s.text}>Nothing comes back often enough to call a habit.</Text>}
              </Block>
              {p.fading.length > 0 && (
                <Block title="Getting better">
                  <PatternList items={p.fading} games={games} />
                </Block>
              )}
            </>
          }
          right={
            <>
              {p.next && (
                <Block title="The next step up">
                  <PatternList items={[p.next]} games={games} />
                </Block>
              )}
              {(p.facts.length > 0 || p.finds > 0) && (
                <Block title="Good to know">
                  {p.finds > 0 && <Text style={s.text}>{p.finds === 1 ? 'You found one good move' : `You found ${p.finds} good moves`} that most players at your level miss.</Text>}
                  {p.facts.map((f) => (
                    <Text key={f} style={s.text}>
                      {f}
                    </Text>
                  ))}
                </Block>
              )}
              <Openings list={openings} />
            </>
          }
        />
      )}
      {missing > 0 && <Openings list={openings} />}
      </View>
    </ScrollView>
  );
}

function Openings({ list }: { list: ReturnType<typeof openingRecords> }) {
  if (!list.length) return null;
  return (
    <Block title="Your openings">
      {list.slice(0, 12).map((o) => (
        <View key={`${o.color}${o.name}`} style={s.opening}>
          <View style={s.flex}>
            <Text style={s.openingName}>{o.name}</Text>
            <Text style={s.quiet}>
              {o.color === 'w' ? 'White' : 'Black'} · {recordText(o)} · theory ends on move {o.leavesOn}
            </Text>
          </View>
          <Text style={s.openingAccuracy}>{formatPct(o.accuracy)}</Text>
        </View>
      ))}
    </Block>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={s.block}>
      <Text style={s.title} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function PatternList({ items, games }: { items: Pattern[]; games: Map<string, Game> }) {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  return items.map((x) => (
    <View key={x.tip} style={s.pattern}>
      <Text style={s.tip}>{x.text}</Text>
      <Text style={s.quiet}>
        In {x.games} of {x.of} games{x.trend ? TREND[x.trend] : ''}
      </Text>
      {x.examples.slice(0, EXAMPLES).map((e) => {
        const g = games.get(e.gameId);
        if (!g) return null;
        return (
          <Pressable key={e.gameId} onPress={() => nav.push('Review', { gameId: e.gameId, ply: e.ply + 1 })} style={({ pressed }) => [s.example, pressed && s.pressed]} accessibilityRole="button">
            <Text style={s.exampleText} numberOfLines={1}>
              Move {Math.floor(e.ply / 2) + 1} against {(g.myColor === 'w' ? g.black : g.white).name}
            </Text>
            <Text style={s.quiet}>{formatDate(g.playedAt)}</Text>
          </Pressable>
        );
      })}
    </View>
  ));
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  body: { paddingHorizontal: space(5), paddingTop: space(3), paddingBottom: space(16) },
  quiet: { fontFamily: font.sans, fontSize: 13, lineHeight: 19, color: color.text3 },
  text: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
  update: { gap: space(3), alignItems: 'flex-start', marginTop: space(4), paddingVertical: space(4), borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.rule },
  block: { marginTop: space(7), gap: space(3) },
  title: { fontFamily: font.serifMedium, fontSize: 21, lineHeight: 28, color: color.text },
  pattern: { gap: 2, paddingBottom: space(2) },
  tip: { fontFamily: font.serif, fontSize: 19, lineHeight: 26, color: color.text },
  example: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space(3), minHeight: 44, borderBottomWidth: 1, borderBottomColor: color.rule },
  exampleText: { flexShrink: 1, fontFamily: font.sans, fontSize: 15, color: color.text },
  pressed: { opacity: 0.6 },
  opening: { flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(2), borderBottomWidth: 1, borderBottomColor: color.rule },
  openingName: { fontFamily: font.sansMedium, fontSize: 15, lineHeight: 21, color: color.text },
  openingAccuracy: { fontFamily: font.mono, fontSize: 15, color: color.text2, fontVariant: ['tabular-nums'] },
});
