import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { slotLabel } from '@margin/core/trainer/daily';
import type { DailySlot } from '@margin/core/trainer/puzzles';
import type { Today as TodayState } from '@margin/app/trainer/daily';
import { BarButton, FrameHeader, HeaderButton, useFrame } from '../../design/BoardFrame';
import { color, font, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import type { RootStackParams } from '../../navigation/types';
import { NoteScroll } from '../review/CoachNote';
import { daily } from './data';
import { PuzzleFrame } from './PuzzleFrame';
import { usePuzzle } from './usePuzzle';
import { useTrainerConfig } from './useTrainerConfig';

/** Today's training: one button to start, 15–20 minutes, then what came of it. */
export function Today({ onPractice }: { onPractice(): void }) {
  // Read again each time the screen is shown: it may be another day.
  const [visit, setVisit] = useState(0);
  useFocusEffect(useCallback(() => setVisit((v) => v + 1), []));
  const today = useStoreQuery(() => daily.today(), [visit], ['puzzle_attempts', 'puzzle_review', 'games', 'game_summary']);
  const { state, session } = usePuzzle();
  const [slot, setSlot] = useState<DailySlot>();
  /** The length chosen before starting; a session already begun keeps its own. */
  const [short, setShort] = useState<boolean>();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();

  const go = async (o: { short: boolean; stretch?: boolean }) => {
    setShort(o.short);
    session.setLoading();
    const pick = await daily.next(o).catch((e: Error) => {
      console.warn('[tactics]', e.message);
      return null;
    });
    setSlot(pick?.opts.daily?.slot);
    if (pick) session.start(pick.puzzle, pick.opts);
    else session.reset();
  };

  /** An upright iPad leaves little height under the board: the lines run on instead of stacking. */
  const low = useFrame().actionsBeside;
  const p = state.puzzle;
  const busy = state.status === 'loading' || !today;
  const header = (
    <FrameHeader title="Puzzles" left={p ? <HeaderButton icon="back" label="Back to today" onPress={() => session.reset()} testID="leave-session" /> : undefined}>
      <HeaderButton icon="chart" label="Progress" onPress={() => nav.navigate('PuzzleProgress')} testID="open-progress" />
    </FrameHeader>
  );

  const practice = <BarButton testID="practice" kind="quiet" grow label="Practice" onPress={onPractice} />;
  const isShort = today?.short ?? false;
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
      <BarButton testID="start" kind="primary" grow label={today?.done ? 'Continue' : 'Start'} onPress={() => void go({ short: isShort })} disabled={busy} />
      {!today?.done && <BarButton testID="start-short" grow label="8 minutes" onPress={() => void go({ short: true })} disabled={busy} />}
      {practice}
    </>
  );

  const lines = today?.finished ? today.recap!.lines : isShort ? today?.shortLines : today?.lines;
  return (
    <PuzzleFrame
      state={state}
      session={session}
      header={header}
      label={slot && slotLabel(slot, p?.source)}
      progress={today?.progress ?? 0}
      quietRating
      onNext={() => void go({ short: short ?? isShort })}
      idle={{
        top: (
          <Text style={s.when} testID="today-when">
            {!today ? ' ' : today.finished ? today.recap!.headline : today.done ? `${today.done} ${today.done === 1 ? 'puzzle' : 'puzzles'} done so far` : 'About 16 minutes'}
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
