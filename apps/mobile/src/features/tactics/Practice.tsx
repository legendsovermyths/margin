import { useCallback, useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { BarButton, FrameHeader, HeaderButton } from '../../design/BoardFrame';
import { color, font, space } from '../../design/tokens';
import { getPuzzleBank } from '../../data/puzzles';
import { useStoreQuery } from '../../data/hooks';
import { getStore } from '../../data/store';
import type { RootStackParams } from '../../navigation/types';
import { dueReviews, recentPuzzleIds } from './data';
import { buildOwnPuzzles, withExtendedLine } from './ownPuzzles';
import { PuzzleFrame } from './PuzzleFrame';
import { setupSummary } from './Setup';
import { useTrainingSetup } from './setupData';
import { usePuzzle } from './usePuzzle';

const EMPTY = {
  bank: 'No puzzles match these filters.',
  games: 'No puzzles from your games yet. Review some games with your chess.com username set, and positions where you missed a clear best move will appear here.',
  review: 'No missed puzzles are due. Come back later, or keep training.',
};
const LEAD = {
  bank: 'Puzzles from the Lichess set at the level you chose.',
  games: 'Positions from your reviewed games where one move was clearly best.',
  review: 'Missed puzzles come back after 1, 3, 7, 14 and 30 days. Solve one cleanly and it waits longer; miss it and it starts again.',
};

/** Puzzles of your own choosing, or (`missed`) the ones you missed that are due. */
export function Practice({ missed, onBack, onMissed }: { missed: boolean; onBack(): void; onMissed(): void }) {
  const { state, session } = usePuzzle();
  const { cfg, own, setOwn, range } = useTrainingSetup(state.rating?.rating);
  const source = missed ? 'review' : cfg.source;
  const due = useStoreQuery((s) => dueReviews(s), [], ['puzzle_review']) ?? 0;
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();

  const next = useCallback(async () => {
    session.setLoading();
    if (source === 'review') {
      const store = await getStore();
      const now = Date.now();
      const dueItem = (await store.allPuzzleReviews()).find((r) => r.dueAt <= now);
      const last = dueItem ? (await store.allAttempts()).filter((a) => a.puzzleId === dueItem.puzzleId).pop() : undefined;
      session.start(last?.puzzle ?? null, { source, rated: false });
      return;
    }
    if (source === 'games') {
      const pool = own ?? (await buildOwnPuzzles());
      if (!own) setOwn(pool);
      const recent = new Set((await (await getStore()).allAttempts()).slice(-200).map((a) => a.puzzleId));
      const fresh = pool.filter((p) => !recent.has(p.id));
      const from = fresh.length ? fresh : pool;
      const pick = from[Math.floor(Math.random() * from.length)];
      session.start(pick ? await withExtendedLine(pick) : null, { source, rated: false });
      return;
    }
    const exclude = await recentPuzzleIds();
    const p = await (await getPuzzleBank()).next({ themes: cfg.themes, minRating: range[0], maxRating: range[1], exclude });
    session.start(p, { source, rated: cfg.rated });
  }, [session, source, own, setOwn, cfg.themes, cfg.rated, range]);

  // Auto-advance after a clean solve, when enabled.
  useEffect(() => {
    if (missed || !cfg.autoNext || state.status !== 'solved') return;
    const t = setTimeout(() => void next(), 1400);
    return () => clearTimeout(t);
  }, [missed, cfg.autoNext, state.status, next]);

  const rating = state.rating;
  const empty = state.status === 'empty';
  const header = (
    <FrameHeader title={missed ? 'Missed puzzles' : 'Practice'} left={<HeaderButton icon="back" label="Back" onPress={onBack} testID="back" />}>
      {rating && !missed && (
        <Text style={s.rating} testID="rating" accessibilityLabel={`Puzzle rating ${Math.round(rating.rating)}`}>
          {Math.round(rating.rating)}
          {state.ratingDelta !== undefined && (
            <Text style={[s.delta, state.ratingDelta >= 0 ? s.up : s.down]} testID="rating-delta">
              {'  '}
              {state.ratingDelta >= 0 ? '+' : '−'}
              {Math.abs(state.ratingDelta)}
            </Text>
          )}
        </Text>
      )}
      {!missed && <HeaderButton icon="settings" label="What to train" onPress={() => nav.navigate('TrainingSetup')} testID="open-setup" />}
    </FrameHeader>
  );

  return (
    <PuzzleFrame
      state={state}
      session={session}
      header={header}
      label={missed ? 'You missed this before' : source === 'games' ? 'From your games' : state.rated ? 'Rated' : 'Casual'}
      onNext={() => void next()}
      idle={{
        top: (
          <Text style={s.summary} numberOfLines={1}>
            {missed ? `${due} due` : setupSummary({ cfg, ownCount: own?.length, range })}
          </Text>
        ),
        dock: (
          <>
            <Text testID="status" accessibilityLabel={`status-${state.status}`} style={[s.msg, empty && s.msgEmpty]}>
              {state.status === 'loading' ? 'Finding a puzzle' : empty ? EMPTY[source] : 'Start when you’re ready'}
            </Text>
            {!empty && <Text style={s.lead}>{LEAD[source]}</Text>}
            <View style={s.flex} />
          </>
        ),
        actions: (
          <>
            <BarButton testID="next" kind="primary" grow label="Start" onPress={() => void next()} disabled={state.status === 'loading' || (missed && empty)} />
            {!missed && due > 0 && <BarButton testID="review-due" grow label={`Missed (${due})`} onPress={onMissed} />}
          </>
        ),
      }}
    />
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  rating: { fontFamily: font.monoMedium, fontSize: 15, color: color.text, fontVariant: ['tabular-nums'], marginRight: space(2) },
  delta: { fontFamily: font.mono, fontSize: 14 },
  up: { color: color.positive },
  down: { color: color.accentInk },
  summary: { fontFamily: font.sans, fontSize: 14, color: color.text2, flexShrink: 1 },
  msg: { fontFamily: font.serif, fontSize: 24, lineHeight: 30, color: color.text },
  msgEmpty: { fontSize: 18, lineHeight: 25, color: color.text2 },
  lead: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text3 },
});
