import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { create } from 'zustand';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { TimeClass } from '@margin/core/types';
import { refreshStats, speedOf } from '@margin/app/journey/journey';
import { changeText, className, resultsText, weekLines, weekTitle } from '@margin/app/journey/words';
import { formatDate } from '@margin/app/lib/format';
import { useAnalysis } from '../../analysis/manager';
import { useSettings } from '../../data/settings';
import { Button, Choice, Empty } from '../../design/components';
import { Icon } from '../../design/icons';
import { Columns, usePage } from '../../design/Page';
import { color, font, space } from '../../design/tokens';
import type { RootStackParams } from '../../navigation/types';
import { fetchChesscomStats, importChessCom } from '../library/importer';
import { RatingChart } from '../tactics/RatingChart';
import { Focus } from './Focus';
import { Block, Form, LinkRow, MilestoneRow, p } from './parts';
import { useJourney, type JourneyData } from './useJourney';

const MILESTONES = 4;

/** You: where your rating is and has been, what to work on, the week, and what you've reached. */
export function YouScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const username = useSettings((st) => st.values.chesscomUsername as string | undefined);
  const data = useJourney();
  useEffect(() => {
    if (data && username) refreshStats(data.chesscom, () => fetchChesscomStats(username));
  }, [data, username]);
  const { two, page, top } = usePage();
  const links = <Links data={data} />;
  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <ScrollView contentContainerStyle={[s.body, { paddingTop: top }]} testID="you">
        <View style={page}>
          <View style={s.top}>
            <Text style={s.title}>You</Text>
            <Pressable accessibilityLabel="Settings" accessibilityRole="button" hitSlop={12} testID="open-settings" onPress={() => nav.navigate('Settings')}>
              <Icon name="settings" color={color.text2} size={24} />
            </Pressable>
          </View>
          <Text style={p.quiet}>{username ? `${username} on chess.com` : 'Import games with your chess.com username, and your own journey shows here.'}</Text>
          {data && !data.journey.games ? (
            <>
              <Empty title="No games of yours yet">Once your games are here, this page follows your rating, your milestones and how you play.</Empty>
              {links}
            </>
          ) : data ? (
            <>
              <Columns
                wideLeft
                left={
                  <>
                    <Speed data={data} />
                    {two && links}
                  </>
                }
                right={
                  <>
                    <Focus data={data} />
                    <WeekBlock data={data} />
                    <Milestones data={data} />
                  </>
                }
              />
              {!two && links}
            </>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** The rating at one speed, over time. */
function Speed({ data }: { data: JourneyData }) {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const { journey: j, summaries, now, chesscom } = data;
  const [picked, setPicked] = useState<TimeClass>();
  const speed = picked && j.classes.includes(picked) ? picked : j.main;
  const at = useMemo(() => (speed ? speedOf(j, speed, summaries, now, chesscom) : undefined), [j, speed, summaries, now, chesscom]);
  if (!speed || !at) return <Text style={[p.text, s.gap]}>Rated chess.com games show here as your rating over time.</Text>;
  const { overview: o, line } = at;
  const peak = o.points.reduce((a, x, i) => (x.rating >= o.points[a]!.rating && i >= Math.min(10, o.points.length - 1) ? i : a), Math.min(10, o.points.length - 1));
  return (
    <View style={s.speed}>
      {j.classes.length > 1 && <Choice label="Speed" value={speed} onChange={setPicked} items={j.classes.map((c) => ({ id: c, label: className(c) }))} />}
      <View style={s.figures}>
        <View>
          <Text style={s.rating} testID="rating">
            {o.rating}
          </Text>
          <Text style={p.quiet}>{o.change ? changeText(o.change.by, o.change.days) : className(speed)}</Text>
        </View>
        {o.peak && (
          <View style={s.peak}>
            <Text style={s.peakValue}>{o.peak.rating}</Text>
            <Text style={p.quiet}>highest, {formatDate(o.peak.at)}</Text>
          </View>
        )}
      </View>
      {line && <Text style={s.line}>{line}</Text>}
      {o.points.length > 2 && <RatingChart points={o.points} step={100} label={`Your ${speed} rating, game by game`} marks={o.points[peak]!.rating !== o.peak?.rating || peak === o.points.length - 1 ? [] : [peak]} />}
      <View style={s.record}>
        <Text style={p.text}>{resultsText(o)}</Text>
        <Form form={o.form} />
      </View>
      {o.bestWin && (
        <Text style={p.text} onPress={() => nav.navigate('Summary', { gameId: o.bestWin!.gameId })}>
          Best win: <Text style={s.strong}>{o.bestWin.opponent}</Text>, rated {o.bestWin.rating}
        </Text>
      )}
    </View>
  );
}

function WeekBlock({ data }: { data: JourneyData }) {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const { week } = data.journey;
  if (!week) return null;
  return (
    <Block title={weekTitle(week)}>
      <View testID="week">
        {weekLines(week).map((l) => (
          <Pressable key={l.label} disabled={!l.gameId} onPress={() => nav.navigate('Summary', { gameId: l.gameId! })} style={({ pressed }) => [s.weekRow, pressed && p.pressed]}>
            <Text style={s.weekLabel}>{l.label}</Text>
            <Text style={[p.text, s.weekText]}>{l.text}</Text>
          </Pressable>
        ))}
      </View>
    </Block>
  );
}

function Milestones({ data }: { data: JourneyData }) {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const { milestones } = data.journey;
  if (!milestones.length) return null;
  return (
    <Block
      title="Milestones"
      aside={
        milestones.length > MILESTONES && (
          <Text style={s.all} accessibilityRole="button" onPress={() => nav.navigate('Milestones')}>
            All {milestones.length}
          </Text>
        )
      }
    >
      <View>
        {milestones.slice(0, MILESTONES).map((m) => (
          <MilestoneRow key={m.id} m={m} onPress={() => nav.navigate('Summary', { gameId: m.gameId })} />
        ))}
      </View>
    </Block>
  );
}

function Links({ data }: { data?: JourneyData }) {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  return (
    <View style={s.links}>
      <LinkRow label="How you play" detail="Your style, next to your level" onPress={() => nav.navigate('HowYouPlay')} testID="open-style" />
      <LinkRow label="Statistics" detail="Results, split every way" onPress={() => nav.navigate('Stats')} testID="open-stats" />
      <LinkRow label="Patterns" detail="What keeps coming back" onPress={() => nav.navigate('Patterns')} />
      <LinkRow label="Puzzle progress" detail="Rating and blind spots" onPress={() => nav.navigate('PuzzleProgress')} />
      <LinkRow label="Studies" onPress={() => nav.navigate('Studies')} />
      <LinkRow label="Import games" onPress={() => nav.navigate('Import')} />
      {data && <History data={data} />}
    </View>
  );
}

/** Fetching your whole history: kept outside the page, which can be left or turned meanwhile. */
const useHistory = create<{ line?: string; busy: boolean }>(() => ({ busy: false }));

async function fetchHistory(username: string): Promise<void> {
  if (useHistory.getState().busy) return;
  useHistory.setState({ busy: true, line: undefined });
  try {
    const r = await importChessCom(username, 10_000, (d, t, label) => useHistory.setState({ line: `Fetching ${label}, ${Math.min(d + 1, t)} of ${t}` }));
    useHistory.setState({ line: r.errors[0] });
  } catch (e) {
    useHistory.setState({ line: (e as Error).message });
  } finally {
    useHistory.setState({ busy: false });
  }
}

/** What this page still doesn't know: games never fetched, and games never reviewed. */
function History({ data }: { data: JourneyData }) {
  const username = useSettings((st) => st.values.chesscomUsername as string | undefined);
  const { line, busy: fetching } = useHistory();
  const enqueue = useAnalysis((st) => st.enqueue);
  const busy = useAnalysis((st) => st.queue.length + (st.currentId ? 1 : 0));
  const unreviewed = data.games.filter((g) => g.myColor && !g.analysedAt);
  const missing = !!username && !data.journey.whole;
  if (!missing && !unreviewed.length) return null;
  return (
    <View style={s.history}>
      {missing && (
        <>
          <Text style={p.text}>{line ?? 'Milestones and your rating graph are complete once all your chess.com games are here.'}</Text>
          <Button label="Get my whole history" disabled={fetching} onPress={() => void fetchHistory(username!)} style={s.start} testID="whole-history" />
        </>
      )}
      {unreviewed.length > 0 && (
        <>
          <Text style={p.text}>{busy ? `Reviewing, ${busy} to go.` : `${unreviewed.length} of your ${data.journey.games} games ${unreviewed.length === 1 ? 'isn’t' : 'aren’t'} reviewed. Reviews tell this page how you play.`}</Text>
          {!busy && <Button label={unreviewed.length === 1 ? 'Review it' : `Review ${unreviewed.length}`} onPress={() => enqueue(unreviewed.map((g) => g.id))} style={s.start} />}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space(5), paddingBottom: space(16) },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: font.serifMedium, fontSize: 34, color: color.text },
  gap: { marginTop: space(6) },
  speed: { marginTop: space(6), gap: space(4) },
  figures: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space(4) },
  rating: { fontFamily: font.serif, fontSize: 60, lineHeight: 66, color: color.text, fontVariant: ['tabular-nums'] },
  peak: { alignItems: 'flex-end', paddingBottom: 1 },
  peakValue: { fontFamily: font.serif, fontSize: 28, lineHeight: 34, color: color.text2, fontVariant: ['tabular-nums'] },
  line: { fontFamily: font.serif, fontSize: 19, lineHeight: 26, color: color.text },
  record: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space(3) },
  strong: { fontFamily: font.sansMedium, color: color.text },
  weekRow: { flexDirection: 'row', gap: space(3), paddingVertical: space(2), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  weekLabel: { width: 112, fontFamily: font.sansMedium, fontSize: 14, lineHeight: 22, color: color.text },
  weekText: { flex: 1 },
  all: { fontFamily: font.sansMedium, fontSize: 14, color: color.text2, paddingVertical: space(1) },
  links: { marginTop: space(8), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule },
  history: { marginTop: space(6), gap: space(3) },
  start: { alignSelf: 'flex-start' },
});
