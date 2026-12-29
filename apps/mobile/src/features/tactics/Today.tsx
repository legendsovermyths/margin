import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { DailyPick, Today as TodayState } from '@margin/app/trainer/daily';
import { BarButton, FrameHeader, HeaderButton, useFrame } from '../../design/BoardFrame';
import { color, font, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import type { RootStackParams } from '../../navigation/types';
import { NoteScroll } from '../review/CoachNote';
import { daily } from './data';
import { PuzzleFrame, isFinished } from './PuzzleFrame';
import { usePuzzle } from './usePuzzle';
import { useTrainerConfig } from './useTrainerConfig';

/** Today's training: a list chosen for you, one button to start, then what came of it. */
export function Today({ onPractice }: { onPractice(): void }) {
  // Read again each time the screen or the app is shown: it may be another day.
  const [visit, setVisit] = useState(0);
  const again = useCallback(() => setVisit((v) => v + 1), []);
  useFocusEffect(again);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && again());
    return () => sub.remove();
  }, [again]);
  const today = useStoreQuery(() => daily.today(), [visit], ['meta:tactics.today', 'meta:coach.focus', 'puzzle_attempts', 'games', 'game_summary']);
  const [choosing, setChoosing] = useState(true);
  const wanting = today?.wanting;
  useEffect(() => {
    void daily
      .visit()
      .catch((e: Error) => console.warn('[tactics]', e.message))
      .finally(() => setChoosing(false));
  }, [visit, wanting]);

  const { state, session } = usePuzzle();
  const [pick, setPick] = useState<DailyPick>();
  const isShort = today?.short ?? false;
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();

  const go = useCallback(
    async (o: { short: boolean; stretch?: boolean }) => {
      await session.settled;
      session.setLoading();
      const found = await daily.next(o).catch((e: Error) => {
        console.warn('[tactics]', e.message);
        return null;
      });
      setPick(found ?? undefined);
      if (found) session.start(found.puzzle, found.opts);
      else session.reset();
    },
    [session],
  );

  // Back to the puzzle you just left, without asking.
  const arrived = useRef(false);
  useEffect(() => {
    if (!today || arrived.current) return;
    arrived.current = true;
    if (today.resume) void go({ short: today.short });
  }, [today, go]);
  // The puzzle was answered on another device: carry on from there.
  const elsewhere = state.status === 'solving' && !state.failed && !!today?.answered.has(state.puzzle!.id);
  useEffect(() => {
    if (elsewhere) void go({ short: isShort });
  }, [elsewhere, go, isShort]);

  /** An upright iPad leaves little height under the board: the lines run on instead of stacking. */
  const low = useFrame().actionsBeside;
  const p = state.puzzle;
  const waiting = choosing && !today?.ready;
  const busy = state.status === 'loading' || !today || waiting;
  const header = (
    <FrameHeader title="Puzzles" left={p ? <HeaderButton icon="back" label="Back to today" onPress={() => session.reset()} testID="leave-session" /> : undefined}>
      <HeaderButton icon="chart" label="Progress" onPress={() => nav.navigate('PuzzleProgress')} testID="open-progress" />
    </FrameHeader>
  );

  const practice = <BarButton testID="practice" kind="quiet" grow label="Practice" onPress={onPractice} />;
  const actions = today?.finished ? (
    <>
      {isShort ? (
        <BarButton testID="keep-going" grow label="Keep going" onPress={() => void go({ short: false })} disabled={busy} />
      ) : (
        today.stretch && <BarButton testID="stretch" grow label="One harder" onPress={() => void go({ short: false, stretch: true })} disabled={busy} />
      )}
      {practice}
    </>
  ) : (
    <>
      <BarButton testID="start" kind="primary" grow label={today && !today.ready && !waiting ? 'Try again' : today?.started ? 'Continue' : 'Start'} onPress={() => void go({ short: isShort })} disabled={busy} />
      {today?.ready && !today.started && <BarButton testID="start-short" grow label={`${today.minutes[1]} minutes`} onPress={() => void go({ short: true })} disabled={busy} />}
      {practice}
    </>
  );

  const about = !today
    ? ' '
    : today.finished
      ? today.recap!.headline
      : !today.ready
        ? waiting
          ? 'Choosing today’s puzzles'
          : 'Today’s puzzles couldn’t be chosen'
        : today.started
          ? `${today.done} of ${today.total} done`
          : `${today.total} puzzles, about ${today.minutes[0]} minutes`;
  const lines = today?.finished ? today.recap!.lines : isShort ? today?.shortLines : today?.lines;
  return (
    <PuzzleFrame
      state={state}
      session={session}
      header={header}
      label={isFinished(state) ? (pick?.why ?? pick?.label) : [pick?.position, pick?.label].filter(Boolean).join(' · ')}
      progress={today?.total ? today.done / today.total : 0}
      quietRating
      onNext={() => void go({ short: isShort })}
      idle={{
        top: (
          <Text style={s.when} testID="today-when">
            {about}
          </Text>
        ),
        bottom: today && <Week today={today} />,
        title: (
          <Text style={s.title} testID="today-title">
            {today?.finished ? 'Done for today' : 'Today’s training'}
          </Text>
        ),
        dock: (
            <NoteScroll>
              <View style={s.lines} testID="today-lines">
                {(low ? [lines?.join(' · ') ?? ''] : lines)?.map((l) => (
                  <Text key={l} style={s.line}>
                    {l}
                  </Text>
                ))}
              </View>
            </NoteScroll>
        ),
        actions,
      }}
    />
  );
}

/** The week as seven quiet marks against the goal. Days without training are simply blank. */
function Week({ today }: { today: TodayState }) {
  const goal = useTrainerConfig().weeklyGoal;
  const trained = today.week.filter((d) => d.done).length;
  const text = trained >= goal ? `${trained} days this week, goal reached` : `${trained} of ${goal} days this week`;
  return (
    <View style={s.week} accessible accessibilityLabel={text}>
      <View style={s.marks}>
        {today.week.map((d) => (
          <View key={d.day} style={[s.mark, d.today && s.markToday, d.done && s.markDone]} />
        ))}
      </View>
      <Text style={s.weekText}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  when: { fontFamily: font.sans, fontSize: 14, color: color.text2, fontVariant: ['tabular-nums'] },
  title: { fontFamily: font.serif, fontSize: 24, lineHeight: 30, color: color.text },
  lines: { gap: space(1) },
  line: { fontFamily: font.sans, fontSize: 15, lineHeight: 21, color: color.text2 },
  week: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  marks: { flexDirection: 'row', gap: space(1) },
  mark: { width: 10, height: 10, borderRadius: 2, backgroundColor: color.surface },
  markToday: { borderWidth: 1, borderColor: color.text3 },
  markDone: { backgroundColor: color.text2 },
  weekText: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
});
