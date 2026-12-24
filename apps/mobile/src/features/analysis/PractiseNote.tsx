import { StyleSheet, Text, View } from 'react-native';
import type { ExplainEngine } from '@margin/app/analysis/explain';
import { PLAY_GOALS, boardFind, boardRecall, dueByStudy, practiseSummary, usePractise, verdictText, type PlayGoal, type PractiseView } from '@margin/app/analysis/practise';
import { nodeAt } from '@margin/core/analysis/tree';
import { ActionBar, BarButton, Strip } from '../../design/BoardFrame';
import { showMenu, type MenuItem } from '../../design/sheet';
import { color, font, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import { NoteScroll } from '../review/CoachNote';
import { noBreak } from '../review/logic';
import { ELO_CHOICES, useBoard } from './store';

// Practising on the board: the task in the strip above it, what became of your
// move under it, and what to do next in the bar.

/** How many missed positions are back, by study. */
export function useDue(): { byStudy: ReadonlyMap<string, number>; total: number } {
  const due = useStoreQuery(async (st) => dueByStudy(await st.allStudies(), await st.allStudyReviews(), Date.now()), [], ['studies', 'study_review']);
  const byStudy = new Map([...(due ?? [])].map(([id, r]) => [id, r.length]));
  return { byStudy, total: [...byStudy.values()].reduce((a, b) => a + b, 0) };
}

/** The ways to practise from the board. */
export function choosePractise(opts: { gameOver: boolean; onPlay(elo: number | null, goal: PlayGoal): void }): void {
  const { root, path, source, orientation } = useBoard.getState();
  const { start } = usePractise.getState();
  const recall = boardRecall(root, source, orientation);
  const turn = (nodeAt(root, path) ?? root).fen.split(' ')[1] === 'b' ? 'Black' : 'White';
  const side = orientation === 'white' ? 'White' : 'Black';
  const items: MenuItem[] = [];
  if (!opts.gameOver) items.push({ label: `Find a good move for ${turn}`, onPress: () => start(boardFind(root, path, source, orientation)) });
  if (recall.length) items.push({ label: `Recall ${side}'s ${recall.length === 1 ? 'move' : `${recall.length} moves`}`, onPress: () => start(recall) });
  if (!opts.gameOver) items.push({ label: `Play ${turn} against Stockfish`, onPress: () => chooseGoal(turn, opts.onPlay) });
  showMenu({
    title: 'Practise',
    message: source.kind === 'chapter' ? 'Positions you miss come back for practice.' : 'Save the board as a study, and positions you miss come back for practice.',
    items,
  });
}

function chooseGoal(turn: string, onPlay: (elo: number | null, goal: PlayGoal) => void): void {
  showMenu({
    title: `What should ${turn} do?`,
    items: PLAY_GOALS.map((g) => ({
      label: g.label,
      onPress: () =>
        showMenu({
          title: 'How strong an opponent?',
          items: ELO_CHOICES.map((e) => ({ label: e ? `Stockfish, Elo ${e}` : 'Stockfish, full strength', onPress: () => onPlay(e, g.id) })),
        }),
    })),
  });
}

export function PractiseStrip({ view }: { view: PractiseView }) {
  const stop = usePractise((st) => st.stop);
  const done = view.session.phase === 'finished';
  return (
    <Strip>
      <Text style={s.task} numberOfLines={1} testID="practise-task">
        {done ? 'Practice done' : view.task}
      </Text>
      <View style={s.flex} />
      {!done && view.progress && <Text style={s.progress}>{view.progress}</Text>}
      {!done && (
        <Text style={s.link} onPress={stop} accessibilityRole="button" testID="practise-stop">
          Stop
        </Text>
      )}
    </Strip>
  );
}

export function PractiseNote({ view }: { view: PractiseView }) {
  const { session } = view;
  const done = session.phase === 'finished';
  const verdict = done ? 'Done' : verdictText(session);
  return (
    <View style={s.dock} testID="practise-note">
      <NoteScroll>
        {verdict ? <Text style={s.verdict}>{verdict}</Text> : null}
        {done ? (
          <Text style={s.text}>{practiseSummary(session)}</Text>
        ) : session.message ? (
          <Text style={s.text}>{noBreak(session.message)}</Text>
        ) : (
          <Text style={s.quiet}>{session.phase === 'checking' ? 'Checking it' : session.phase === 'ask' ? 'Play it on the board' : ''}</Text>
        )}
      </NoteScroll>
    </View>
  );
}

export function PractiseBar({ view, engine }: { view: PractiseView; engine: ExplainEngine | undefined }) {
  const { session } = view;
  const { start, retry, show, next, stop } = usePractise.getState();
  const last = session.at + 1 >= session.items.length;
  const goOn = session.phase === 'shown' || (session.phase === 'right' && (view.item.kind === 'find' || !!session.message));
  return (
    <ActionBar>
      {session.phase === 'finished' && session.misses.length > 0 && <BarButton label="Practise misses" grow onPress={() => start(session.misses)} testID="practise-misses" />}
      {session.phase === 'finished' && <BarButton label="Back to board" kind="primary" grow onPress={stop} testID="practise-done" />}
      {(session.phase === 'ask' || session.phase === 'wrong') && <BarButton label="Show move" grow onPress={() => show(engine)} testID="practise-show" />}
      {session.phase === 'wrong' && <BarButton label="Try again" kind="primary" grow onPress={retry} testID="practise-retry" />}
      {goOn && <BarButton label={session.items.length === 1 ? 'Done' : last ? 'Finish' : 'Next'} kind="primary" grow onPress={next} testID="practise-next" />}
    </ActionBar>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  task: { flexShrink: 1, fontFamily: font.sans, fontSize: 14, color: color.text2 },
  progress: { fontFamily: font.mono, fontSize: 12, color: color.text3, fontVariant: ['tabular-nums'] },
  link: { fontFamily: font.sansMedium, fontSize: 14, color: color.text, paddingVertical: space(2), paddingLeft: space(3) },
  dock: { flex: 1, paddingHorizontal: space(5), paddingTop: space(2) },
  verdict: { fontFamily: font.sansMedium, fontSize: 15, lineHeight: 28, color: color.text },
  text: { fontFamily: font.serif, fontSize: 19, lineHeight: 26, color: color.text },
  quiet: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text3 },
});
