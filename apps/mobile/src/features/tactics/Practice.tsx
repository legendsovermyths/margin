import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { solverColor, themeLabel, type SetTag } from '@margin/core/trainer/puzzles';
import { RUSH_LABEL, RUSH_MISSES, clock, rushBest } from '@margin/core/trainer/rush';
import { currentSet } from '@margin/core/trainer/sets';
import { EMPTY, LEAD, MODES, levelSummary, roundLines, rushLine } from '@margin/app/trainer/practice';
import { RushRun } from '@margin/app/trainer/rush';
import { BarButton, FrameHeader, HeaderButton } from '../../design/BoardFrame';
import { color, font, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import type { RootStackParams } from '../../navigation/types';
import { NoteScroll } from '../review/CoachNote';
import { practice } from './data';
import { PuzzleFrame, isFinished } from './PuzzleFrame';
import { usePuzzle } from './usePuzzle';
import { useTrainerConfig } from './useTrainerConfig';

/** Training of your own choosing: what it is comes from "What to practise", one tap away. */
export function Practice({ onBack }: { onBack(): void }) {
  const cfg = useTrainerConfig();
  const { mode } = cfg;
  const { state, session } = usePuzzle();
  const [run] = useState(() => new RushRun(session, practice));
  const rush = useSyncExternalStore(run.subscribe, run.getState);
  useEffect(() => run.dispose, [run]);
  const attempts = useStoreQuery((s) => s.allAttempts(), [], ['puzzle_attempts']);
  const set = useMemo(() => currentSet(attempts ?? []), [attempts]);
  const playing = useRef<SetTag | undefined>(undefined);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();

  const clear = useCallback(() => {
    run.clear();
    session.reset();
  }, [run, session]);
  // Choosing something else starts afresh.
  useEffect(clear, [mode, clear]);
  // Back to the puzzle you just left.
  useEffect(() => {
    void practice.resume(mode, cfg).then((pick) => {
      if (!pick || session.getState().status !== 'idle') return;
      playing.current = pick.opts.set;
      session.start(pick.puzzle, pick.opts);
    });
    // Only on arriving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const next = useCallback(
    async (o: { newSet?: boolean; fresh?: boolean } = {}) => {
      if (mode === 'rush') return void run.start(cfg.rushKind, cfg.rushTheme || undefined);
      await session.settled;
      session.setLoading();
      const start = o.newSet ? { id: String(Date.now()), size: cfg.setSize, round: 1 } : undefined;
      const pick = await practice.next(mode, cfg, { start, playing: o.fresh ? undefined : playing.current });
      playing.current = pick?.opts.set;
      if (!pick && mode === 'set') session.reset();
      else session.start(pick?.puzzle ?? null, pick?.opts ?? { source: 'bank', rated: false });
    },
    [mode, cfg, run, session],
  );

  // Auto-advance after a clean solve, when enabled.
  useEffect(() => {
    if (!cfg.autoNext || mode !== 'bank' || state.status !== 'solved') return;
    const t = setTimeout(() => void next(), 1400);
    return () => clearTimeout(t);
  }, [cfg.autoNext, mode, state.status, next]);

  const p = state.puzzle;
  const busy = state.status === 'loading';
  const empty = state.status === 'empty';
  const inRush = rush.status !== 'idle';
  const rating = state.rating;
  const tag = playing.current;
  const done = set?.rounds.find((r) => r.round === tag?.round)?.done ?? 0;
  const label = mode === 'set' && tag ? `Round ${tag.round}, ${isFinished(state) ? done : done + 1} of ${tag.size}` : mode === 'bank' ? (state.rated ? 'Rated' : 'Casual') : undefined;

  const header = (
    <FrameHeader title={MODES.find((m) => m.id === mode)!.label} left={<HeaderButton icon="back" label="Back" onPress={p || inRush ? clear : onBack} testID="back" />}>
      {rating && mode === 'bank' && (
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
    </FrameHeader>
  );

  const change = <BarButton testID="open-setup" grow label="Change" onPress={() => nav.navigate('TrainingSetup')} />;
  const repeat = mode === 'set' && set;
  const round = set?.rounds[set.rounds.length - 1];
  const start = mode === 'set' && set && round ? (round.done < set.size ? 'Continue' : 'Start') : 'Start';
  const best = rushBest(attempts ?? [], inRush ? rush.kind : cfg.rushKind, inRush ? rush.theme : cfg.rushTheme || undefined, rush.id);

  const summary =
    mode === 'bank'
      ? levelSummary(cfg)
      : mode === 'rush'
        ? `${RUSH_LABEL[cfg.rushKind]}${cfg.rushTheme ? ` · ${themeLabel(cfg.rushTheme).toLowerCase()}` : ''}`
        : mode === 'set' && !set
          ? `${cfg.setSize} puzzles · ${levelSummary(cfg)}`
          : MODES.find((m) => m.id === mode)!.about;

  const over = rush.status === 'over';
  const idle = inRush
    ? {
        top: <RushClock endsAt={rush.endsAt} full={rush.kind === 'open' || over ? undefined : Number(rush.kind) * 60_000} label={RUSH_LABEL[rush.kind]} theme={rush.theme} />,
        bottom: <Text style={s.summary}>{over ? ' ' : p ? `Best move for ${solverColor(p) === 'white' ? 'White' : 'Black'}` : ' '}</Text>,
        dock: (
          <>
            <Text style={s.score} testID="rush-score" accessibilityLabel={`rush-${rush.status}`}>
              {rush.solved} <Text style={s.scoreOf}>solved</Text>
            </Text>
            <Text style={s.lead}>{over ? rushLine(rush.solved, best) : `${rush.misses} of ${RUSH_MISSES} misses`}</Text>
            <View style={s.flex} />
          </>
        ),
        actions: over ? (
          <>
            <BarButton testID="next" kind="primary" grow label="Again" onPress={() => void next()} />
            {change}
          </>
        ) : (
          <BarButton testID="rush-stop" kind="quiet" grow label="Stop" onPress={run.stop} />
        ),
      }
    : {
        top: (
          <Text style={s.summary} numberOfLines={1}>
            {summary}
          </Text>
        ),
        title: (
            <Text testID="status" accessibilityLabel={`status-${state.status}`} style={[s.msg, empty && s.msgEmpty]}>
              {busy ? 'Finding a puzzle' : empty ? EMPTY[mode] : repeat ? `Round ${set.next.tag.round}` : 'Start when you’re ready'}
            </Text>
        ),
        dock: (
            <NoteScroll>
              {!empty && !repeat && <Text style={s.lead}>{LEAD[mode]}</Text>}
              {mode === 'rush' && best !== undefined && <Text style={s.fact}>Your best: {best}</Text>}
              {repeat &&
                [...roundLines(set)].reverse().map((l) => (
                  <Text key={l} style={s.fact}>
                    {l}
                  </Text>
                ))}
            </NoteScroll>
        ),
        actions: (
          <>
            <BarButton testID="next" kind="primary" grow label={start} onPress={() => void next({ fresh: true, newSet: mode === 'set' && !set })} disabled={busy} />
            {mode === 'set' && set && <BarButton testID="new-set" grow label="New set" onPress={() => void next({ fresh: true, newSet: true })} disabled={busy} />}
            {change}
          </>
        ),
      };

  return <PuzzleFrame state={state} session={session} header={header} label={label} quietRating={mode !== 'bank'} bare={inRush} onNext={() => void next()} idle={idle} />;
}

/** The time left in a rush, or what kind it is without a clock. */
function RushClock({ endsAt, full, label, theme }: { endsAt?: number; full?: number; label: string; theme?: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!endsAt) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [endsAt]);
  return (
    <>
      <Text style={full ? s.clock : s.summary}>{full ? clock(endsAt ? Math.max(0, endsAt - now) : full) : label}</Text>
      <View style={s.flex} />
      {theme && <Text style={s.summary}>{themeLabel(theme)}</Text>}
    </>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  rating: { fontFamily: font.monoMedium, fontSize: 15, color: color.text, fontVariant: ['tabular-nums'], marginRight: space(4) },
  delta: { fontFamily: font.mono, fontSize: 14 },
  up: { color: color.positive },
  down: { color: color.accentInk },
  summary: { fontFamily: font.sans, fontSize: 14, color: color.text2, flexShrink: 1 },
  clock: { fontFamily: font.monoMedium, fontSize: 16, color: color.text, fontVariant: ['tabular-nums'] },
  msg: { fontFamily: font.serif, fontSize: 24, lineHeight: 30, color: color.text },
  msgEmpty: { fontSize: 18, lineHeight: 25, color: color.text2 },
  lead: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text3 },
  fact: { fontFamily: font.sans, fontSize: 15, lineHeight: 21, color: color.text, marginTop: space(1) },
  score: { fontFamily: font.serif, fontSize: 40, lineHeight: 46, color: color.text, fontVariant: ['tabular-nums'] },
  scoreOf: { fontFamily: font.sans, fontSize: 16, color: color.text2 },
});
