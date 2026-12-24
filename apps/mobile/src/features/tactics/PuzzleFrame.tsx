import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { openBrowserAsync } from 'expo-web-browser';
import { chessgroundDests } from 'chessops/compat';
import { opponentElo, solverColor, themeLabel, type Puzzle } from '@margin/core/trainer/puzzles';
import { pvPositions, sanOfUci, tryPositionFromFen } from '@margin/core/chess/position';
import { addLine, createTree } from '@margin/core/analysis/tree';
import type { PuzzleSession, SessionState } from '@margin/app/trainer/session';
import { useBoard, usePractice } from '../analysis/store';
import { NoteScroll } from '../review/CoachNote';
import { Board, PromotionPicker, type Key, type Movable, type PromotionRole, type Shape } from '../../board';
import { ActionBar, BarButton, BoardFrame, Strip, useFrame } from '../../design/BoardFrame';
import { showMenu } from '../../design/sheet';
import { color, font, space } from '../../design/tokens';
import { useBoardLook } from '../../data/appearance';
import { TAB_BAR_STYLE } from '../../navigation/tabBar';
import type { RootStackParams, TabParams } from '../../navigation/types';
import { useWhy } from './useWhy';

export const isFinished = (s: SessionState) => s.status === 'solved' || s.status === 'failed' || s.status === 'revealed';

/**
 * A puzzle on the shared board frame: whose move above the board, what the
 * opponent just played below it, then what to do and, once finished, why the
 * solution works. Only that text scrolls. Before a puzzle the screen using it
 * says what goes in the dock and the action bar.
 */
export function PuzzleFrame({
  state,
  session,
  header,
  label,
  progress,
  quietRating,
  bare,
  idle,
  onNext,
}: {
  state: SessionState;
  session: PuzzleSession;
  header: ReactNode;
  /** What this puzzle is, at the right of the top strip. */
  label?: string;
  /** 0–1 through a session. */
  progress?: number;
  /** In a daily session, the puzzle's rating isn't shown. */
  quietRating?: boolean;
  /** Show `idle` around the board during the puzzle too (a rush has its own score and clock). */
  bare?: boolean;
  /** Shown while there is no puzzle. */
  idle: { top: ReactNode; bottom?: ReactNode; /** Heads the dock; on an upright iPad, where the dock is low, it sits under the board instead. */ title?: ReactNode; dock: ReactNode; actions: ReactNode };
  onNext(): void;
}) {
  const [promo, setPromo] = useState<{ from: Key; to: Key }>();
  const nav = useNavigation<CompositeNavigationProp<BottomTabNavigationProp<TabParams, 'Tactics'>, NativeStackNavigationProp<RootStackParams>>>();
  const look = useBoardLook();
  const p = state.puzzle;
  /** The puzzle the text around the board is about. */
  const shown = bare ? undefined : p;
  // On an upright iPad the board fills the width, so during a puzzle its text has the tab bar's place.
  const low = useFrame().actionsBeside;
  const alone = low && (!!shown || !!bare);
  /** Before a puzzle the tabs stay, and the text uses the rows around the board. */
  const spread = low && !alone && !!idle.title;
  useLayoutEffect(() => {
    if (!alone) return;
    nav.setOptions({ tabBarStyle: { display: 'none' } });
    return () => nav.setOptions({ tabBarStyle: TAB_BAR_STYLE });
  }, [alone, nav]);
  const orientation = p ? solverColor(p) : 'white';
  const pos = useMemo(() => tryPositionFromFen(state.fen), [state.fen]);
  const finished = isFinished(state);
  const why = useWhy(p, finished);
  const canMove = state.status === 'solving' || (state.status === 'wrong' && !state.wrongShown);
  useEffect(() => setPromo(undefined), [state.fen]);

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
  const shapes = useMemo<Shape[]>(() => {
    const { from, to } = state.hint ?? {};
    return from ? [{ orig: from as Key, dest: to as Key | undefined, brush: 'green' }] : [];
  }, [state.hint]);

  const side = orientation === 'white' ? 'White' : 'Black';
  const other = side === 'White' ? 'Black' : 'White';

  const open = (puzzle: Puzzle, at: 'start' | 'end') => {
    // The puzzle and its solution on the analysis board, from the position you solved. Playing it
    // out starts after the solution instead, against Stockfish at about your level.
    const t = createTree(puzzle.fen);
    const path = addLine(t, [], puzzle.moves);
    usePractice.getState().set({ active: at === 'end', side: orientation === 'white' ? 'w' : 'b', ...(at === 'end' ? { elo: opponentElo(state.rating?.rating ?? 1500) } : {}) });
    useBoard.getState().load(t, { source: { kind: 'scratch', title: `Puzzle ${puzzle.id}` }, path: at === 'end' ? path : path.slice(0, 1), orientation });
    nav.navigate('Tabs', { screen: 'Analysis' });
  };
  // Carrying on from the puzzle, and where it came from, behind one button.
  const more = (puzzle: Puzzle) => {
    const items = [];
    if (!pvPositions(puzzle.fen, puzzle.moves).pop()?.isEnd()) items.push({ label: 'Play it out against Stockfish', onPress: () => open(puzzle, 'end') });
    if (puzzle.source) items.push({ label: 'Open your game', onPress: () => nav.navigate('Review', { gameId: puzzle.source!.gameId, ply: puzzle.source!.ply }) });
    if (puzzle.game) items.push({ label: 'Original game on Lichess', onPress: () => void openBrowserAsync(`https://lichess.org/${puzzle.game}`) });
    return items;
  };

  const toMove = state.status === 'opponent' && state.step === 1 && !state.playedSan.length ? other : side;
  const top = !shown || !p ? (
    spread ? (
      <>
        {idle.top}
        <View style={s.flex} />
        {idle.bottom}
      </>
    ) : (
      idle.top
    )
  ) : finished ? (
    <Text style={[s.stripMain, s.stripQuiet]} numberOfLines={1}>
      {p.source ? `From your game${p.source.played ? `, where you played ${p.source.played}` : ''}` : quietRating ? (label ?? ' ') : `Puzzle rated ${p.rating}`}
    </Text>
  ) : (
    <>
      <View style={[s.chip, toMove === 'White' ? s.chipWhite : s.chipBlack]} />
      <Text style={s.stripMain} numberOfLines={1}>
        {toMove} to move
      </Text>
      <View style={s.flex} />
      <Text style={s.stripMeta} numberOfLines={1} testID="puzzle-label">
        {label}
      </Text>
    </>
  );

  // What the opponent just played, which the puzzle starts from.
  const opening = p?.moves[0] ? sanOfUci(p.fen, p.moves[0]) : undefined;
  const bottom =
    spread ? (
      idle.title
    ) : !shown && idle.bottom ? (
      idle.bottom
    ) : (
      <Text style={s.stripMeta} numberOfLines={1}>
        {finished && p ? p.themes.map(themeLabel).join(' · ') : p && opening && state.status !== 'opponent' ? `${other} played ${opening}` : ' '}
      </Text>
    );

  const note = [state.refutation, state.hint?.text].filter(Boolean).join('\n') || undefined;
  const dock = (
    <View style={[s.dock, spread && s.dockSpread]}>
      {progress !== undefined && shown && (
        <View style={s.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}>
          <View style={[s.fill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      )}
      {!shown ? (
        <>
          {!spread && idle.title}
          {idle.dock}
        </>
      ) : (
        <>
          <Status state={state} side={side} />
          {finished ? (
            <NoteScroll>
              <Info state={state} why={why} />
            </NoteScroll>
          ) : (
            <NoteScroll>{note ? <Text style={s.note} testID="puzzle-note">{note}</Text> : null}</NoteScroll>
          )}
        </>
      )}
    </View>
  );

  const extra = p && finished ? more(p) : [];
  const actions = !shown || !p ? (
    idle.actions
  ) : finished ? (
    <>
      <BarButton testID="retry" icon="retry" label="Retry" onPress={session.retry} />
      <BarButton testID="next" kind="primary" grow label="Next puzzle" onPress={onNext} />
      <BarButton testID="analyse" icon="analysis" label="Analyse" onPress={() => open(p, 'start')} />
      {extra.length > 0 && <BarButton testID="puzzle-more" icon="more" label="More" onPress={() => showMenu({ items: extra })} />}
    </>
  ) : (
    <>
      <BarButton testID="hint" icon="idea" grow label={state.hint ? 'More help' : 'Hint'} onPress={session.hint} disabled={!canMove || !!state.hint?.to} />
      <BarButton testID="reveal" kind="quiet" grow label="Show solution" onPress={session.reveal} />
    </>
  );

  return (
    <BoardFrame
      tabBar={!alone}
      testID="puzzles"
      header={header}
      top={<Strip>{top}</Strip>}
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
      bottom={<Strip>{bottom}</Strip>}
      dock={dock}
      actions={<ActionBar>{actions}</ActionBar>}
    />
  );
}

/** What to do now. */
function Status({ state, side }: { state: SessionState; side: string }) {
  const msg = ((): { text: string; quiet?: boolean; tone?: 'bad' | 'good' } => {
    switch (state.status) {
      case 'opponent':
        if (state.step === 1 && !state.playedSan.length) return { text: 'Watch the opponent’s move', quiet: true };
        return { text: 'Correct. Keep going' };
      case 'solving':
        return { text: state.playedSan.length ? 'Correct. Keep going' : (state.prompt ?? `Find the best move for ${side}`) };
      case 'checking':
        return { text: 'Checking your move', quiet: true };
      case 'wrong':
        return { text: !state.blind ? 'That’s not it. Try again' : state.puzzle?.quiet ? 'That gives something away. Try again' : 'There was something better. Try again', tone: 'bad' };
      case 'solved':
        return { text: `Solved${state.elapsedMs ? ` in ${(state.elapsedMs / 1000).toFixed(1)}s` : ''}`, tone: 'good' };
      case 'failed':
        return { text: 'Solved, not cleanly' };
      case 'revealed':
        return { text: 'Solution shown' };
      default:
        return { text: 'Finding a puzzle', quiet: true };
    }
  })();
  return (
    <Text testID="status" accessibilityLabel={`status-${state.status}`} style={[s.msg, msg.text.length > 34 && s.msgLong, msg.quiet && s.msgQuiet, msg.tone === 'bad' && s.bad, msg.tone === 'good' && s.good]}>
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
            <Text key={l} style={s.note}>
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
  chip: { width: 12, height: 12, borderRadius: 2, borderWidth: StyleSheet.hairlineWidth, borderColor: color.ruleStrong },
  chipWhite: { backgroundColor: color.text },
  chipBlack: { backgroundColor: '#2B2D33' },
  stripMain: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  stripQuiet: { fontFamily: font.sans, fontSize: 14, color: color.text2, flexShrink: 1 },
  stripMeta: { fontFamily: font.sans, fontSize: 13, color: color.text3, flexShrink: 1 },
  dock: { flex: 1, paddingHorizontal: space(5), paddingTop: space(3), gap: space(2) },
  dockSpread: { paddingLeft: space(4), paddingTop: 0 },
  track: { position: 'absolute', top: 0, left: space(5), right: space(5), height: 2, backgroundColor: color.rule },
  fill: { height: 2, backgroundColor: color.text2 },
  msg: { fontFamily: font.serif, fontSize: 24, lineHeight: 30, color: color.text },
  msgLong: { fontSize: 20, lineHeight: 26 },
  msgQuiet: { color: color.text2 },
  bad: { color: color.accentInk },
  good: { color: color.positive },
  info: { gap: space(2), paddingBottom: space(4) },
  why: { gap: space(1) },
  solution: { fontFamily: font.mono, fontSize: 14, lineHeight: 20, color: color.text },
  note: { fontFamily: font.sans, fontSize: 15, lineHeight: 21, color: color.text },
  quiet: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
});
