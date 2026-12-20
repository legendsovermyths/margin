import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { openBrowserAsync } from 'expo-web-browser';
import { chessgroundDests } from 'chessops/compat';
import type { PuzzleBankInfo } from '@margin/app/puzzles/types';
import { LEVELS, lichessToChesscom, solverColor, themeLabel, type Puzzle } from '@margin/core/trainer/puzzles';
import { tryPositionFromFen } from '@margin/core/chess/position';
import { addLine, createTree } from '@margin/core/analysis/tree';
import { useBoard } from '../analysis/store';
import { Board, PromotionPicker, type Key, type Movable, type PromotionRole, type Shape } from '../../board';
import { Button, Rule } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { useBoardLook } from '../../data/appearance';
import { getPuzzleBank } from '../../data/puzzles';
import { getStore } from '../../data/store';
import type { RootStackParams } from '../../navigation/types';
import { useTrainerConfig } from './useTrainerConfig';
import { recentPuzzleIds } from './data';
import { buildOwnPuzzles, withExtendedLine } from './ownPuzzles';
import { usePuzzleSession, type SessionState } from './usePuzzleSession';
import { useWhy } from './useWhy';
import { Setup, SetupSheet } from './Setup';

/** Wide enough for the board beside the panel (iPad landscape). */
export const WIDE = 900;
/** Room kept under the board for the prompt and buttons, in a single column. */
const PANEL_MIN = 168;
/** The line above the board. */
const LINE_H = 36;

/** One puzzle at a time: the desktop's Train and Review misses tabs. */
export function Trainer({ mode }: { mode: 'train' | 'review' }) {
  const cfg = useTrainerConfig();
  const source = mode === 'review' ? 'review' : cfg.source;
  const session = usePuzzleSession(source);
  const { state } = session;
  const [info, setInfo] = useState<PuzzleBankInfo>();
  const [matchCount, setMatchCount] = useState<number>();
  const [own, setOwn] = useState<Puzzle[]>();
  const [promo, setPromo] = useState<{ from: Key; to: Key }>();
  const [area, setArea] = useState<{ w: number; h: number }>();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const look = useBoardLook();

  useEffect(() => {
    void getPuzzleBank()
      .then((b) => b.info())
      .then(setInfo)
      .catch((e: Error) => console.warn('[tactics] puzzle bank', e.message));
  }, []);
  // Puzzles from your games, again each time the screen is shown (games may have been reviewed since).
  useFocusEffect(
    useCallback(() => {
      if (source === 'games') void buildOwnPuzzles().then(setOwn);
    }, [source]),
  );

  const range = useMemo<[number, number]>(() => {
    if (cfg.level === 'custom') return cfg.custom;
    const lvl = LEVELS.find((l) => l.id === cfg.level);
    if (lvl) return lvl.range;
    const r = Math.round(state.rating?.rating ?? 1500);
    return [r - 150, r + 150];
  }, [cfg.level, cfg.custom, state.rating?.rating]);

  useEffect(() => {
    if (source !== 'bank') return;
    let alive = true;
    const t = setTimeout(
      () =>
        void getPuzzleBank()
          .then((b) => b.count({ themes: cfg.themes, minRating: range[0], maxRating: range[1] }))
          .then((n) => alive && setMatchCount(n)),
      150,
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [cfg.themes, range, source]);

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
  }, [session, source, own, cfg.themes, cfg.rated, range]);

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

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setArea((a) => (a && a.w === width && a.h === height ? a : { w: width, h: height }));
  };
  // Two columns on an iPad, and on any screen wider than it is tall (a phone in landscape).
  const wide = !!area && (area.w >= WIDE || area.w > area.h * 1.2);
  // Whole-point squares; on a phone the board spans the width, on an iPad it leaves room for the panel.
  const boardSize = !area
    ? 0
    : Math.max(160, Math.floor((wide ? Math.min(area.h - LINE_H - space(4), area.w * 0.58) : Math.min(area.w, area.h - LINE_H - PANEL_MIN)) / 8) * 8);

  const side = orientation === 'white' ? 'White' : 'Black';
  const rating = state.rating;

  // The rating leads the panel beside the board (as on the desktop) and closes it under the board.
  const ratingBlock = (
    <View style={s.ratingBlock}>
      <Text style={s.label}>Puzzle rating</Text>
      <Text style={s.ratingSub}>
        {rating ? `${Math.round(rating.rating)} · ≈ chess.com ${lichessToChesscom(rating.rating)}` : '–'}
        {rating ? (rating.rd > 110 ? ' · provisional' : ` · ±${Math.round(rating.rd * 2)}`) : ''}
      </Text>
    </View>
  );
  const panel = (
    <>
      {wide && ratingBlock}
      {wide && <Rule />}
      <Status state={state} source={source} side={side} />
      <View style={s.actions}>
        {!p || finished || state.status === 'empty' || state.status === 'idle' ? (
          <Button
            testID="next"
            variant="primary"
            label={p ? 'Next puzzle' : mode === 'review' ? 'Start review' : 'Start'}
            onPress={() => void next()}
            disabled={state.status === 'loading'}
          />
        ) : (
          <>
            <Button testID="hint" label="Hint" onPress={session.hint} disabled={!canMove && state.status !== 'wrong'} />
            <Button testID="reveal" label="Show solution" variant="quiet" onPress={session.reveal} />
          </>
        )}
        {p && finished && (
          <>
            <Button testID="retry" label="Retry" variant="quiet" onPress={session.retry} />
            {p.game && <Button label="Original game" variant="quiet" onPress={() => void openBrowserAsync(`https://lichess.org/${p.game}`)} />}
            <Button
              label="Analyse"
              variant="quiet"
              onPress={() => {
                // The puzzle and its solution on the analysis board, from the position you solved.
                const t = createTree(p.fen);
                const path = addLine(t, [], p.moves);
                useBoard.getState().load(t, { source: { kind: 'scratch', title: `Puzzle ${p.id}` }, path: path.slice(0, 1), orientation });
                nav.navigate('Tabs', { screen: 'Analysis' });
              }}
            />
            {p.source && <Button label="Open game" variant="quiet" onPress={() => nav.navigate('Review', { gameId: p.source!.gameId, ply: p.source!.ply })} />}
          </>
        )}
      </View>
      {p && finished && <Info puzzle={p} state={state} why={why} />}
      <Rule />
      {mode === 'train' ? (
        wide ? (
          <Setup cfg={cfg} info={info} ownCount={own?.length} range={range} matchCount={matchCount} rating={state.rating?.rating} />
        ) : (
          <SetupSheet cfg={cfg} info={info} ownCount={own?.length} range={range} matchCount={matchCount} rating={state.rating?.rating} />
        )
      ) : (
        <Text style={s.note}>Missed puzzles come back after 1, 3, 7, 14 and 30 days. Solve one cleanly to move it to the next interval; miss it and it starts again.</Text>
      )}
      <Rule />
      {!wide && ratingBlock}
    </>
  );

  return (
    <View style={[s.root, wide && s.rootWide]} onLayout={onLayout}>
      {area && (
        <>
          <View style={[s.boardCol, { width: wide ? boardSize : area.w }]}>
            <View style={[s.line, wide && s.lineWide, { width: boardSize }]}>
              <Text style={s.lineText} numberOfLines={1}>
                {p ? (state.status === 'opponent' && state.step === 1 ? 'Opponent to move' : `You play ${side}`) : 'Puzzle'}
              </Text>
              <Text style={s.lineRating} testID="rating">
                {rating ? Math.round(rating.rating) : '–'}
                {state.ratingDelta !== undefined && (
                  <Text style={[s.delta, state.ratingDelta >= 0 ? s.up : s.down]} testID="rating-delta">
                    {'  '}
                    {state.ratingDelta >= 0 ? '+' : '−'}
                    {Math.abs(state.ratingDelta)}
                  </Text>
                )}
              </Text>
            </View>
            <View style={{ width: boardSize, height: boardSize }}>
              <Board
                fen={state.fen}
                orientation={orientation}
                lastMove={state.lastMove as [Key, Key] | undefined}
                check={pos?.isCheck()}
                shapes={shapes}
                movable={movable}
                theme={look.theme}
                pieceSet={look.pieceSet}
                size={boardSize}
              />
              {promo && (
                <PromotionPicker
                  dest={promo.to}
                  color={orientation}
                  orientation={orientation}
                  size={boardSize}
                  theme={look.theme}
                  pieceSet={look.pieceSet}
                  onPick={onPromote}
                  onCancel={() => setPromo(undefined)}
                />
              )}
            </View>
          </View>
          <ScrollView style={s.panelScroll} contentContainerStyle={[s.panel, wide && s.panelWide]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {panel}
          </ScrollView>
        </>
      )}
    </View>
  );
}

function Status({ state, source, side }: { state: SessionState; source: 'bank' | 'games' | 'review'; side: string }) {
  const msg = (() => {
    switch (state.status) {
      case 'idle':
        return { text: source === 'review' ? 'Missed puzzles that are due come back here.' : 'Choose what to train below, then start.' };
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
        return { text: 'Finished, but not cleanly: this counts as a miss and will come back for review.' };
      case 'revealed':
        return { text: 'Solution shown. This puzzle will come back for review.' };
    }
  })();
  return (
    <Text testID="status" accessibilityLabel={`status-${state.status}`} style={[s.msg, msg.quiet && s.msgQuiet, msg.tone === 'bad' && s.bad, msg.tone === 'good' && s.good]}>
      {msg.text}
    </Text>
  );
}

function Info({ puzzle: p, state, why }: { puzzle: Puzzle; state: SessionState; why: { lines: string[]; checking: boolean } }) {
  return (
    <View style={s.info} testID="info">
      <Text style={s.solution}>{state.playedSan.join(' ')}</Text>
      {(why.lines.length > 0 || why.checking) && (
        <View style={s.why} testID="why">
          {why.lines.map((l) => (
            <Text key={l} style={s.whyLine}>
              {l}
            </Text>
          ))}
          {why.checking && <Text style={s.quiet}>Checking with the engine</Text>}
        </View>
      )}
      <Text style={s.meta}>
        {p.source ? (
          `From your game${p.source.played ? `, where you played ${p.source.played}` : ''}`
        ) : (
          <>
            Puzzle rating <Text style={s.mono}>{p.rating}</Text> <Text style={s.quiet}>≈ chess.com {lichessToChesscom(p.rating)}</Text>
          </>
        )}
      </Text>
      {p.themes.length > 0 && <Text style={s.themes}>{p.themes.map(themeLabel).join(' · ')}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  rootWide: { flexDirection: 'row', paddingHorizontal: space(6), paddingTop: space(2), gap: space(6) },
  boardCol: { alignItems: 'center' },
  line: { height: LINE_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space(4) },
  lineWide: { paddingHorizontal: 0 },
  lineText: { fontFamily: font.sans, fontSize: 14, color: color.text2, flexShrink: 1 },
  lineRating: { fontFamily: font.monoMedium, fontSize: 15, color: color.text, fontVariant: ['tabular-nums'] },
  delta: { fontFamily: font.mono, fontSize: 14 },
  up: { color: color.positive },
  down: { color: color.accentInk },
  panelScroll: { flex: 1 },
  panel: { paddingHorizontal: space(4), paddingTop: space(4), paddingBottom: space(16), gap: space(4) },
  panelWide: { paddingHorizontal: 0, paddingTop: LINE_H },
  msg: { fontFamily: font.serif, fontSize: 21, lineHeight: 28, color: color.text },
  msgQuiet: { color: color.text2 },
  bad: { color: color.accentInk },
  good: { color: color.positive },
  info: { gap: space(1) },
  solution: { fontFamily: font.mono, fontSize: 14, color: color.text },
  why: { gap: space(1), paddingVertical: space(2) },
  whyLine: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text },
  meta: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  mono: { fontFamily: font.mono, color: color.text2, fontVariant: ['tabular-nums'] },
  quiet: { fontFamily: font.sans, fontSize: 14, color: color.text3 },
  themes: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: color.text3 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2), alignItems: 'center' },
  ratingBlock: { gap: space(1) },
  label: { fontFamily: font.sansMedium, fontSize: 13, color: color.text3 },
  ratingSub: { fontFamily: font.mono, fontSize: 14, color: color.text2, fontVariant: ['tabular-nums'] },
  note: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
});
