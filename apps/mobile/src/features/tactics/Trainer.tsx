import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { openBrowserAsync } from 'expo-web-browser';
import { chessgroundDests } from 'chessops/compat';
import { lichessToChesscom, solverColor, themeLabel, type Puzzle } from '@margin/core/trainer/puzzles';
import { sanOfUci, tryPositionFromFen } from '@margin/core/chess/position';
import { addLine, createTree } from '@margin/core/analysis/tree';
import { useBoard } from '../analysis/store';
import { NoteScroll } from '../review/CoachNote';
import { Board, PromotionPicker, type Key, type Movable, type PromotionRole, type Shape } from '../../board';
import { ActionBar, BarButton, BoardFrame, FrameHeader, HeaderButton, Strip } from '../../design/BoardFrame';
import { showMenu } from '../../design/sheet';
import { color, font, space } from '../../design/tokens';
import { useBoardLook } from '../../data/appearance';
import { getPuzzleBank } from '../../data/puzzles';
import { getStore } from '../../data/store';
import type { RootStackParams } from '../../navigation/types';
import { recentPuzzleIds } from './data';
import { buildOwnPuzzles, withExtendedLine } from './ownPuzzles';
import { setupSummary } from './Setup';
import { useTrainingSetup } from './setupData';
import { useTrainerConfig } from './useTrainerConfig';
import { usePuzzleSession, type SessionState } from './usePuzzleSession';
import { useWhy } from './useWhy';

export type TrainerMode = 'train' | 'review';

/**
 * Puzzles on the shared board frame: the prompt above the board, what the
 * opponent just played below it, then what to do and, once finished, why the
 * solution works. Only that text scrolls. `review` replays missed puzzles that
 * are due.
 */
export function Trainer({ mode, due, onMode }: { mode: TrainerMode; due: number; onMode(m: TrainerMode): void }) {
  const configured = useTrainerConfig().source;
  const source = mode === 'review' ? 'review' : configured;
  const session = usePuzzleSession(source);
  const { state } = session;
  const { cfg, own, setOwn, range } = useTrainingSetup(state.rating?.rating);
  const [promo, setPromo] = useState<{ from: Key; to: Key }>();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const look = useBoardLook();

  const next = useCallback(async () => {
    session.setLoading();
    setPromo(undefined);
    if (source === 'review') {
      const store = await getStore();
      const now = Date.now();
      const dueItem = (await store.allPuzzleReviews()).find((r) => r.dueAt <= now);
      const last = dueItem ? (await store.allAttempts()).filter((a) => a.puzzleId === dueItem.puzzleId).pop() : undefined;
      session.start(last?.puzzle ?? null, { rated: false });
      return;
    }
    if (source === 'games') {
      const pool = own ?? (await buildOwnPuzzles());
      if (!own) setOwn(pool);
      const recent = new Set((await recentPuzzleIds(200)).filter((id) => id.startsWith('g:')));
      const fresh = pool.filter((p) => !recent.has(p.id));
      const pick = (fresh.length ? fresh : pool)[Math.floor(Math.random() * (fresh.length || pool.length))];
      session.start(pick ? await withExtendedLine(pick) : null, { rated: false });
      return;
    }
    const exclude = await recentPuzzleIds();
    const p = await (await getPuzzleBank()).next({ themes: cfg.themes, minRating: range[0], maxRating: range[1], exclude });
    session.start(p, { rated: cfg.rated });
  }, [session, source, own, setOwn, cfg.themes, cfg.rated, range]);

  const p = state.puzzle;
  const orientation = p ? solverColor(p) : 'white';
  const pos = useMemo(() => tryPositionFromFen(state.fen), [state.fen]);
  const finished = state.status === 'solved' || state.status === 'failed' || state.status === 'revealed';
  const why = useWhy(p, finished);
  const canMove = state.status === 'solving' || (state.status === 'wrong' && !state.wrongShown);

  const onMove = useCallback(
    (from: Key, to: Key) => {
      const piece = pos?.board.get(from.charCodeAt(0) - 97 + (Number(from[1]) - 1) * 8);
      if (piece?.role === 'pawn' && (to[1] === '8' || to[1] === '1')) setPromo({ from, to });
      else session.move(`${from}${to}`);
    },
    [pos, session],
  );
  const onPromote = (role: PromotionRole) => {
    if (promo) session.move(`${promo.from}${promo.to}${role}`);
    setPromo(undefined);
  };

  const movable = useMemo<Movable | undefined>(
    () => (canMove && pos ? { color: orientation, dests: chessgroundDests(pos) as Map<Key, Key[]>, onMove } : undefined),
    [canMove, pos, orientation, onMove],
  );
  const shapes = useMemo<Shape[]>(() => (state.hintSquare ? [{ orig: state.hintSquare as Key, brush: 'green' }] : []), [state.hintSquare]);

  // Auto-advance after a clean solve, when enabled.
  useEffect(() => {
    if (mode !== 'train' || !cfg.autoNext || state.status !== 'solved') return;
    const t = setTimeout(() => void next(), 1400);
    return () => clearTimeout(t);
  }, [mode, cfg.autoNext, state.status, next]);

  const side = orientation === 'white' ? 'White' : 'Black';
  const rating = state.rating;
  const ready = !p || state.status === 'empty' || state.status === 'idle';

  const analyse = (puzzle: Puzzle) => {
    // The puzzle and its solution on the analysis board, from the position you solved.
    const t = createTree(puzzle.fen);
    const path = addLine(t, [], puzzle.moves);
    useBoard.getState().load(t, { source: { kind: 'scratch', title: `Puzzle ${puzzle.id}` }, path: path.slice(0, 1), orientation });
    nav.navigate('Tabs', { screen: 'Analysis' });
  };
  // Where the puzzle came from, behind one button.
  const origins = (puzzle: Puzzle) => {
    const items = [];
    if (puzzle.source) items.push({ label: 'Open your game', onPress: () => nav.navigate('Review', { gameId: puzzle.source!.gameId, ply: puzzle.source!.ply }) });
    if (puzzle.game) items.push({ label: 'Original game on Lichess', onPress: () => void openBrowserAsync(`https://lichess.org/${puzzle.game}`) });
    return items;
  };

  const header = (
    <FrameHeader title="Puzzles">
      {rating && (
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
      <HeaderButton icon="chart" label="Progress" onPress={() => nav.navigate('PuzzleProgress')} testID="open-progress" />
      <HeaderButton icon="settings" label="What to train" onPress={() => nav.navigate('TrainingSetup')} testID="open-setup" />
    </FrameHeader>
  );

  const toMove = p && (state.status === 'opponent' && state.step === 1 ? (side === 'White' ? 'Black' : 'White') : side);
  const top = (
    <Strip>
      {p && !finished ? <View style={[s.chip, toMove === 'White' ? s.chipWhite : s.chipBlack]} /> : null}
      <Text style={[s.stripMain, (!p || finished) && s.stripQuiet]} numberOfLines={1}>
        {finished && p
          ? p.source
            ? `From your game${p.source.played ? `, where you played ${p.source.played}` : ''}`
            : `Puzzle ${p.rating} · ≈ chess.com ${lichessToChesscom(p.rating)}`
          : p
            ? `${toMove} to move`
            : mode === 'review'
              ? 'Missed puzzles'
              : setupSummary({ cfg, ownCount: own?.length, range })}
      </Text>
      <View style={s.flex} />
      {mode === 'review' ? (
        <Text style={s.stripLink} onPress={() => onMode('train')} accessibilityRole="button" testID="back-to-training">
          Back to training
        </Text>
      ) : p && !finished ? (
        <Text style={s.stripMeta} numberOfLines={1}>
          {cfg.source === 'games' ? 'From your games' : state.rated ? 'Rated' : 'Casual'}
        </Text>
      ) : null}
    </Strip>
  );

  // What the opponent just played, which the puzzle starts from.
  const opening = p?.moves[0] ? sanOfUci(p.fen, p.moves[0]) : undefined;
  const bottom = (
    <Strip>
      <Text style={s.stripMeta} numberOfLines={1}>
        {finished && p
          ? p.themes.map(themeLabel).join(' · ')
          : p && opening && state.status !== 'opponent'
            ? `${side === 'White' ? 'Black' : 'White'} played ${opening}`
            : ' '}
      </Text>
    </Strip>
  );

  const lead =
    !p || ready
      ? mode === 'review'
        ? 'Missed puzzles come back after 1, 3, 7, 14 and 30 days. Solve one cleanly and it waits longer; miss it and it starts again.'
        : cfg.source === 'games'
          ? 'Positions from your reviewed games where one move was clearly best.'
          : 'Puzzles from the Lichess set at the level you chose.'
      : p.source
        ? `From your game${p.source.played ? ', where you played ' + p.source.played : ''}.`
        : `Puzzle rated ${p.rating}. Its themes show once you finish.`;

  const dock = (
    <View style={s.dock}>
      <Status state={state} source={source} side={side} />
      {finished && p ? (
        <NoteScroll>
          <Info state={state} why={why} />
        </NoteScroll>
      ) : (
        <>
          <Text style={s.lead}>{lead}</Text>
          <View style={s.flex} />
        </>
      )}
      {mode === 'train' && due > 0 && (ready || finished) && (
        <Text style={s.due} onPress={() => onMode('review')} accessibilityRole="button" testID="review-due">
          {due === 1 ? '1 missed puzzle is due' : `${due} missed puzzles are due`}
          <Text style={s.dueLink}>{'   Review'}</Text>
        </Text>
      )}
    </View>
  );

  const extra = p && finished ? origins(p) : [];
  const actions = (
    <ActionBar>
      {ready ? (
        <BarButton
          testID="next"
          kind="primary"
          grow
          label={mode === 'review' ? 'Start review' : 'Start'}
          onPress={() => void next()}
          disabled={state.status === 'loading' || (mode === 'review' && state.status === 'empty')}
        />
      ) : finished ? (
        <>
          <BarButton testID="retry" icon="retry" label="Retry" onPress={session.retry} />
          <BarButton testID="next" kind="primary" grow label="Next puzzle" onPress={() => void next()} disabled={state.status === 'loading'} />
          <BarButton testID="analyse" icon="analysis" label="Analyse" onPress={() => analyse(p)} />
          {extra.length > 0 && <BarButton testID="puzzle-more" icon="more" label="Where it comes from" onPress={() => showMenu({ items: extra })} />}
        </>
      ) : (
        <>
          <BarButton testID="hint" icon="idea" grow label="Hint" onPress={session.hint} disabled={!canMove && state.status !== 'wrong'} />
          <BarButton testID="reveal" kind="quiet" grow label="Show solution" onPress={session.reveal} />
        </>
      )}
    </ActionBar>
  );

  return (
    <BoardFrame
      tabBar
      testID="puzzles"
      header={header}
      top={top}
      margin={{ kind: 'rule' }}
      board={(size) => (
        <>
          <Board
            fen={state.fen}
            orientation={orientation}
            lastMove={state.lastMove as [Key, Key] | undefined}
            check={pos?.isCheck()}
            shapes={shapes}
            movable={movable}
            theme={look.theme}
            pieceSet={look.pieceSet}
            size={size}
          />
          {promo && (
            <PromotionPicker
              dest={promo.to}
              color={orientation}
              orientation={orientation}
              size={size}
              theme={look.theme}
              pieceSet={look.pieceSet}
              onPick={onPromote}
              onCancel={() => setPromo(undefined)}
            />
          )}
        </>
      )}
      bottom={bottom}
      dock={dock}
      actions={actions}
    />
  );
}

/** What to do now. Before a puzzle, in Train, it says what is being trained. */
function Status({ state, source, side }: { state: SessionState; source: 'bank' | 'games' | 'review'; side: string }) {
  const msg = (() => {
    switch (state.status) {
      case 'idle':
        return { text: source === 'review' ? 'Missed puzzles that are due' : 'Start when you’re ready' };
      case 'loading':
        return { text: 'Finding a puzzle', quiet: true };
      case 'empty':
        return {
          text:
            source === 'review'
              ? 'No missed puzzles are due. Come back later, or keep training.'
              : source === 'games'
                ? 'No puzzles from your games yet. Review some games with your chess.com username set, and positions where you missed a clear best move will appear here.'
                : 'No puzzles match these filters.',
          quiet: true,
        };
      case 'opponent':
        if (state.step === 1) return { text: 'Watch the opponent’s move', quiet: true };
        return { text: `Correct. Keep going: find the best move for ${side}` };
      case 'solving':
        return { text: state.playedSan.length ? `Correct. Keep going: find the best move for ${side}` : `Find the best move for ${side}` };
      case 'wrong':
        return { text: 'That’s not it. Try again, or show the solution.', tone: 'bad' as const };
      case 'solved':
        return { text: `Solved${state.elapsedMs ? ` in ${(state.elapsedMs / 1000).toFixed(1)}s` : ''}`, tone: 'good' as const };
      case 'failed':
        return { text: 'Solved, not cleanly' };
      case 'revealed':
        return { text: 'Solution shown' };
    }
  })();
  return (
    <Text testID="status" accessibilityLabel={`status-${state.status}`} style={[s.msg, msg.quiet && s.msgQuiet, msg.tone === 'bad' && s.bad, msg.tone === 'good' && s.good]}>
      {msg.text}
    </Text>
  );
}

/** Once a puzzle ends: the moves, why they work, and whether it comes back. */
function Info({ state, why }: { state: SessionState; why: { lines: string[]; checking: boolean } }) {
  return (
    <View style={s.info} testID="info">
      <Text style={s.solution}>{state.playedSan.join(' ')}</Text>
      {(why.lines.length > 0 || why.checking) && (
        <View testID="why" style={s.why}>
          {why.lines.map((l) => (
            <Text key={l} style={s.whyLine}>
              {l}
            </Text>
          ))}
          {why.checking && <Text style={s.quiet}>Checking with the engine</Text>}
        </View>
      )}
      {state.failed && <Text style={s.quiet}>It comes back for review.</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  rating: { fontFamily: font.monoMedium, fontSize: 15, color: color.text, fontVariant: ['tabular-nums'], marginRight: space(2) },
  delta: { fontFamily: font.mono, fontSize: 14 },
  up: { color: color.positive },
  down: { color: color.accentInk },
  chip: { width: 12, height: 12, borderRadius: 2, borderWidth: StyleSheet.hairlineWidth, borderColor: color.ruleStrong },
  chipWhite: { backgroundColor: color.text },
  chipBlack: { backgroundColor: '#2B2D33' },
  stripMain: { fontFamily: font.sansMedium, fontSize: 15, color: color.text, flexShrink: 1 },
  stripQuiet: { fontFamily: font.sans, fontSize: 14, color: color.text2 },
  stripMeta: { fontFamily: font.sans, fontSize: 13, color: color.text3, flexShrink: 1 },
  stripLink: { fontFamily: font.sansMedium, fontSize: 14, color: color.text, paddingVertical: space(2) },
  dock: { flex: 1, paddingHorizontal: space(5), paddingTop: space(3), gap: space(2) },
  msg: { fontFamily: font.serif, fontSize: 24, lineHeight: 30, color: color.text },
  msgQuiet: { color: color.text2 },
  bad: { color: color.accentInk },
  good: { color: color.positive },
  lead: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text3 },
  info: { gap: space(2), paddingBottom: space(4) },
  why: { gap: space(1) },
  solution: { fontFamily: font.mono, fontSize: 14, lineHeight: 20, color: color.text },
  whyLine: { fontFamily: font.sans, fontSize: 15, lineHeight: 21, color: color.text },
  quiet: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  due: { fontFamily: font.sans, fontSize: 14, color: color.text2, paddingVertical: space(2) },
  dueLink: { fontFamily: font.sansMedium, color: color.text },
});
