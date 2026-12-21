import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { create } from 'zustand';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { openBrowserAsync } from 'expo-web-browser';
import { chessgroundDests } from 'chessops/compat';
import { lichessToChesscom, solverColor, themeLabel, type Puzzle } from '@margin/core/trainer/puzzles';
import { tryPositionFromFen } from '@margin/core/chess/position';
import { addLine, createTree } from '@margin/core/analysis/tree';
import { useBoard } from '../analysis/store';
import { Board, PromotionPicker, type Key, type Movable, type PromotionRole, type Shape } from '../../board';
import { Button, Rule } from '../../design/components';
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

/** Wide enough for the board beside the panel (iPad landscape). */
export const WIDE = 900;
/**
 * Room kept under the board in a single column, so nothing below it is ever
 * cut off: the prompt, the buttons, and once a puzzle ends the solution, why
 * it works and the puzzle's rating and themes. Fixed per screen, so the board
 * does not change size between puzzles.
 */
export const PANEL_RESERVE = 256;
/** The line above the board beside the panel (iPad); a phone shows the rating in the tab row instead. */
const LINE_H = 36;

/** Your puzzle rating and the last puzzle's change to it, for the tab row on a phone. */
export const useShownRating = create<{ rating?: number; delta?: number }>(() => ({}));

const INFO_SCALES = [0.92, 0.85, 0.78, 0.72, 0.66, 0.6];

/** One puzzle at a time: the desktop's Train and Review misses tabs. */
export function Trainer({ mode }: { mode: 'train' | 'review' }) {
  const configured = useTrainerConfig().source;
  const source = mode === 'review' ? 'review' : configured;
  const session = usePuzzleSession(source);
  const { state } = session;
  const { cfg, own, setOwn, range } = useTrainingSetup(state.rating?.rating);
  const [promo, setPromo] = useState<{ from: Key; to: Key }>();
  const [area, setArea] = useState<{ w: number; h: number }>();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const look = useBoardLook();
  /** On a phone, how much the finished puzzle's text is scaled to fit under the board (never clipped, the board never resized). */
  const [infoScale, setInfoScale] = useState(1);

  useEffect(() => {
    if (mode === 'train') useShownRating.setState({ rating: state.rating?.rating, delta: state.ratingDelta });
  }, [mode, state.rating?.rating, state.ratingDelta]);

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
  // A new puzzle, or new lines in its explanation, starts again at full size.
  useEffect(() => setInfoScale(1), [state.puzzle?.id, finished, why.lines.length, why.checking]);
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
    : Math.max(160, Math.floor((wide ? Math.min(area.h - LINE_H - space(4), area.w * 0.58) : Math.min(area.w, area.h - PANEL_RESERVE)) / 8) * 8);
  const panelRoom = area && !wide ? area.h - boardSize : undefined;

  const side = orientation === 'white' ? 'White' : 'Black';
  const rating = state.rating;
  const analyse = (puzzle: Puzzle) => {
    // The puzzle and its solution on the analysis board, from the position you solved.
    const t = createTree(puzzle.fen);
    const path = addLine(t, [], puzzle.moves);
    useBoard.getState().load(t, { source: { kind: 'scratch', title: `Puzzle ${puzzle.id}` }, path: path.slice(0, 1), orientation });
    nav.navigate('Tabs', { screen: 'Analysis' });
  };
  // Where the puzzle came from, behind one button so the row fits a phone.
  const more = (puzzle: Puzzle) => {
    const items = [];
    if (puzzle.source) items.push({ label: 'Open your game', onPress: () => nav.navigate('Review', { gameId: puzzle.source!.gameId, ply: puzzle.source!.ply }) });
    if (puzzle.game) items.push({ label: 'Original game on Lichess', onPress: () => void openBrowserAsync(`https://lichess.org/${puzzle.game}`) });
    return items;
  };

  // Beside the board (iPad) the panel opens with your rating, as on the desktop; on a phone the line above the board shows it.
  const ratingBlock = (
    <View style={s.ratingBlock}>
      <Text style={s.label}>Puzzle rating</Text>
      <Text style={s.ratingSub}>
        {rating ? `${Math.round(rating.rating)} · ≈ chess.com ${lichessToChesscom(rating.rating)}` : '–'}
        {rating ? (rating.rd > 110 ? ' · provisional' : ` · ±${Math.round(rating.rd * 2)}`) : ''}
      </Text>
    </View>
  );
  const ready = !p || finished || state.status === 'empty' || state.status === 'idle';
  const extra = p && finished ? more(p) : [];
  const panel = (
    <View
      style={[s.panel, wide && s.panelWide]}
      onLayout={(e) => {
        // Too tall for the room under the board: step the explanation's size down until it fits.
        if (panelRoom !== undefined && e.nativeEvent.layout.height > panelRoom + 0.5) setInfoScale((k) => INFO_SCALES.find((x) => x < k) ?? k);
      }}
    >
      {wide && ratingBlock}
      {wide && <Rule />}
      <Status state={state} source={source} side={side} summary={mode === 'train' ? setupSummary({ cfg, ownCount: own?.length, range }) : undefined} />
      <View style={s.actions}>
        {ready ? (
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
            <Button label="Analyse" variant="quiet" onPress={() => analyse(p)} />
            {extra.length > 0 && <Button testID="puzzle-more" label="More" variant="quiet" onPress={() => showMenu({ items: extra })} />}
          </>
        )}
      </View>
      {p && finished && <Info puzzle={p} state={state} why={why} scale={infoScale} />}
    </View>
  );

  return (
    <View style={[s.root, wide && s.rootWide]} onLayout={onLayout}>
      {area && (
        <>
          <View style={[s.boardCol, { width: wide ? boardSize : area.w }]}>
            {wide && (
              <View style={[s.line, s.lineWide, { width: boardSize }]}>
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
            )}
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
          {panel}
        </>
      )}
    </View>
  );
}

/** What to do now. Before a puzzle, in Train, it says what is being trained. */
function Status({ state, source, side, summary }: { state: SessionState; source: 'bank' | 'games' | 'review'; side: string; summary?: string }) {
  const msg = (() => {
    switch (state.status) {
      case 'idle':
        return source === 'review'
          ? { text: 'Missed puzzles come back after 1, 3, 7, 14 and 30 days. Solve one cleanly and it waits longer; miss it and it starts again.', quiet: true }
          : { text: summary ?? 'Puzzles', quiet: true };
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
        return { text: 'Solved, but not cleanly. It comes back for review.' };
      case 'revealed':
        return { text: 'Solution shown. It comes back for review.' };
    }
  })();
  return (
    <Text testID="status" accessibilityLabel={`status-${state.status}`} style={[s.msg, msg.quiet && s.msgQuiet, msg.tone === 'bad' && s.bad, msg.tone === 'good' && s.good]}>
      {msg.text}
    </Text>
  );
}

/** Once a puzzle ends: the moves, why they work, and where the puzzle comes from. */
function Info({ puzzle: p, state, why, scale = 1 }: { puzzle: Puzzle; state: SessionState; why: { lines: string[]; checking: boolean }; scale?: number }) {
  const k = (t: { fontSize: number; lineHeight: number }) => ({ fontSize: Math.round(t.fontSize * scale * 2) / 2, lineHeight: Math.round(t.lineHeight * scale) });
  const origin = p.source ? `From your game${p.source.played ? `, where you played ${p.source.played}` : ''}` : `Puzzle ${p.rating} ≈ chess.com ${lichessToChesscom(p.rating)}`;
  const themes = p.themes.map(themeLabel).join(' · ');
  return (
    <View style={s.info} testID="info">
      <Text style={[s.solution, k(SOLUTION)]}>{state.playedSan.join(' ')}</Text>
      {(why.lines.length > 0 || why.checking) && (
        <View testID="why">
          {why.lines.map((l) => (
            <Text key={l} style={[s.whyLine, k(WHY)]}>
              {l}
            </Text>
          ))}
          {why.checking && <Text style={s.quiet}>Checking with the engine</Text>}
        </View>
      )}
      <Text style={[s.meta, k(META)]}>
        {origin}
        {themes ? <Text style={s.themes}>{`  ·  ${themes}`}</Text> : null}
      </Text>
    </View>
  );
}

const SOLUTION = { fontSize: 14, lineHeight: 20 };
const WHY = { fontSize: 15, lineHeight: 21 };
const META = { fontFamily: font.sans, fontSize: 13, lineHeight: 18 };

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
  panel: { paddingHorizontal: space(4), paddingTop: space(3), paddingBottom: space(3), gap: space(3) },
  panelWide: { paddingHorizontal: 0, paddingTop: LINE_H, gap: space(4) },
  msg: { fontFamily: font.serif, fontSize: 19, lineHeight: 26, color: color.text },
  msgQuiet: { color: color.text2 },
  bad: { color: color.accentInk },
  good: { color: color.positive },
  info: { gap: space(1), paddingTop: space(1), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule },
  solution: { fontFamily: font.mono, ...SOLUTION, color: color.text },
  whyLine: { fontFamily: font.sans, ...WHY, color: color.text },
  meta: { ...META, color: color.text2, fontVariant: ['tabular-nums'] },
  quiet: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  /** Takes the meta line's (possibly scaled) size. */
  themes: { color: color.text3 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2), alignItems: 'center' },
  ratingBlock: { gap: space(1) },
  label: { fontFamily: font.sansMedium, fontSize: 13, color: color.text3 },
  ratingSub: { fontFamily: font.mono, fontSize: 14, color: color.text2, fontVariant: ['tabular-nums'] },
});
