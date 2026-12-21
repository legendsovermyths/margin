import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { chessgroundDests } from 'chessops/compat';
import { addMove, createTree, mainlinePath, nodeAt, nodesOn, treeToPgn, type Path, type Shape as TreeShape } from '@margin/core/analysis/tree';
import { fenKey, tryPositionFromFen } from '@margin/core/chess/position';
import { openingAt } from '@margin/core/openings/book';
import { formatEval } from '@margin/core/maths/winprob';
import type { LiveEvent } from '@margin/core/engine/types';
import type { ClassifyOutput } from '@margin/core/pipeline/passes';
import type { MoveClass } from '@margin/core/types';
import { Board, DrawToolbar, PromotionPicker, type Key, type Shape, type UserBrush } from '../../board';
import { ActionBar, BarButton, BoardFrame, FrameHeader, HeaderButton, Strip, useFrame } from '../../design/BoardFrame';
import { Icon } from '../../design/icons';
import { showMenu, showMessage, type MenuItem } from '../../design/sheet';
import { color, font, space } from '../../design/tokens';
import { useBoardLook } from '../../data/appearance';
import { getStore } from '../../data/store';
import type { RootStackParams, TabParams } from '../../navigation/types';
import { playMove, shutdownEngines, useLiveEngine } from './engine';
import { useThreat } from './hooks';
import { boardPlace, marginWin, numberedLine } from './logic';
import { sharePgn } from './share';
import { MoveTree } from './MoveTree';
import { EnginePanel, terminalText } from './panels';
import { ELO_CHOICES, mainlinePly, useBoard, useLive, usePractice, useSheets } from './store';
import { saveChapter } from './studies';
import { useView } from './view';

type Nav = NativeStackNavigationProp<RootStackParams>;

const USER_COLORS = ['green', 'red', 'blue', 'yellow'];

function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setActive(st === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

/** The latest practice search; only it may clear the thinking flag. */
let thinkSeq = 0;

/**
 * The analysis board on the shared board frame: the engine's best line above
 * the board, the opening below it, the move tree in the dock and the tools in
 * the bar. Engine lines, the explorer and the tablebase are in a sheet.
 */
export function AnalysisScreen() {
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<TabParams, 'Analysis'>>();
  const frame = useFrame();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const sheets = useSheets((st) => st.open);
  // Engines run while the board is on screen (sheets over it included) and the app is in front.
  const awake = appActive && (focused || sheets > 0);

  const load = useBoard((st) => st.load);
  const root = useBoard((st) => st.root);
  const path = useBoard((st) => st.path);
  const version = useBoard((st) => st.version);
  const orientation = useBoard((st) => st.orientation);
  const source = useBoard((st) => st.source);
  const headers = useBoard((st) => st.headers);
  const goto = useBoard((st) => st.goto);
  const play = useBoard((st) => st.play);
  const setShapes = useBoard((st) => st.setShapes);
  const view = useView();
  const practice = usePractice();
  const look = useBoardLook();
  const [promo, setPromo] = useState<{ from: Key; to: Key }>();
  const [pencil, setPencil] = useState(false);
  const [brush, setBrush] = useState<UserBrush>('green');

  useEffect(() => {
    if (awake) return;
    shutdownEngines();
    usePractice.getState().set({ thinking: false });
  }, [awake]);
  useEffect(() => () => shutdownEngines(), []);

  // Open a game from Review: Analysis { gameId, ply, line?, at? }.
  const params = route.params;
  useEffect(() => {
    if (!params?.gameId) return;
    const { gameId, ply = 0, line = [] } = params;
    const at = params.at ?? line.length;
    let alive = true;
    void (async () => {
      const store = await getStore();
      const game = await store.getGame(gameId);
      if (!game || !alive) return;
      const [plies, annotations] = await Promise.all([store.plies(gameId), store.annotations(gameId)]);
      const t = createTree(game.initialFen);
      let p: Path = [];
      const mainline: Path[] = [[]];
      for (const pl of plies) {
        const next = addMove(t, p, pl.uci);
        if (!next) break;
        p = next;
        mainline.push(p);
      }
      // The review's verdicts, on the game's own moves.
      const classify = annotations.find((a) => a.passId === 'classify')?.data as ClassifyOutput | undefined;
      const marks: Record<string, MoveClass> = {};
      classify?.moves.forEach((m, i) => {
        const id = mainline[i + 1]?.at(-1);
        if (id) marks[id] = m.cls;
      });
      // A line tried in Review comes along as a variation from its branch point.
      let cursor = mainline[Math.min(ply, mainline.length - 1)] ?? [];
      const linePaths: Path[] = [];
      for (const uci of line) {
        const next = addMove(t, cursor, uci);
        if (!next) break;
        cursor = next;
        linePaths.push(next);
      }
      if (linePaths.length) cursor = linePaths[Math.max(0, Math.min(at, linePaths.length) - 1)]!;
      if (!alive) return;
      usePractice.getState().set({ active: false });
      load(t, {
        headers: { ...game.headers },
        source: { kind: 'game', gameId, title: `${game.white.name} – ${game.black.name}`, marks },
        path: cursor,
        orientation: game.myColor === 'b' ? 'black' : 'white',
      });
      nav.setParams({ gameId: undefined } as never);
    })();
    return () => {
      alive = false;
    };
  }, [params, load, nav]);

  const node = nodeAt(root, path) ?? root;
  const fen = node.fen;
  const pos = useMemo(() => tryPositionFromFen(fen), [fen]);
  const turn: 'white' | 'black' = fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const engineTurn = practice.active && (turn === 'white' ? 'w' : 'b') !== practice.side;
  const gameOver = !!pos && (pos.isEnd() || pos.isInsufficientMaterial());

  // Live engine and threat are hidden during practice so they don't give the game away.
  const live = useLiveEngine(fen, awake && view.engine && !practice.active, view.lines, view.depthCap);
  const ev = live && live.fen === fen ? live : undefined;
  const threat = useThreat(fen, awake && view.threat && !practice.active);
  // The panels sheet reads what the engines see from here.
  useEffect(() => useLive.setState({ ev, threat }), [ev, threat]);
  useEffect(() => () => useLive.setState({ ev: undefined, threat: {} }), []);

  // Autosave chapters.
  useEffect(() => {
    if (source.kind !== 'chapter' || !source.studyId || !source.chapterId) return;
    const t = setTimeout(() => void saveChapter(source.studyId!, source.chapterId!, { pgn: treeToPgn(root, headers), orientation }), 600);
    return () => clearTimeout(t);
  }, [version, orientation, source, root, headers]);

  // Practice: the engine replies.
  useEffect(() => {
    if (!practice.active || !engineTurn || gameOver || !awake) return;
    let alive = true;
    const mine = ++thinkSeq;
    usePractice.getState().set({ thinking: true });
    const t = setTimeout(() => {
      void playMove({ fen, elo: practice.elo, movetimeMs: practice.elo === null ? 1500 : 700 })
        .then((uci) => {
          const st = useBoard.getState();
          // Only play if the user hasn't moved on in the meantime.
          if (alive && uci && nodeAt(st.root, st.path)?.fen === fen) st.play(uci);
        })
        .catch((e: Error) => console.warn('[analysis] practice:', e.message))
        .finally(() => mine === thinkSeq && usePractice.getState().set({ thinking: false }));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [practice.active, engineTurn, fen, gameOver, practice.elo, awake]);

  const onMove = useCallback(
    (from: Key, to: Key) => {
      const piece = tryPositionFromFen(fen)?.board.get(from.charCodeAt(0) - 97 + (Number(from[1]) - 1) * 8);
      if (piece?.role === 'pawn' && (to[1] === '8' || to[1] === '1')) {
        setPromo({ from, to });
        return;
      }
      play(`${from}${to}`);
    },
    [fen, play],
  );

  const movable = useMemo(() => {
    if (!pos || gameOver || engineTurn) return undefined;
    return { color: turn, dests: chessgroundDests(pos) as Map<Key, Key[]>, onMove };
  }, [pos, gameOver, engineTurn, turn, onMove]);

  const shapes = useMemo<Shape[]>(() => {
    const out: Shape[] = [];
    // The engine's move, as Review shows the better move; its other lines are in the panels sheet.
    const best = view.arrows && view.engine && !practice.active ? ev?.lines[0]?.pvUci[0] : undefined;
    if (best) out.push({ orig: best.slice(0, 2) as Key, dest: best.slice(2, 4) as Key, brush: 'better' });
    if (view.threat && threat.line?.pvUci[0] && threat.fen && !practice.active) {
      const u = threat.line.pvUci[0];
      out.push({ orig: u.slice(0, 2) as Key, dest: u.slice(2, 4) as Key, brush: 'threat' });
    }
    return out;
  }, [view.arrows, view.engine, view.threat, ev, threat, practice.active]);

  const userShapes = useMemo<Shape[]>(
    () => (node.shapes ?? []).map((sh) => ({ orig: sh.orig as Key, dest: sh.dest as Key | undefined, brush: sh.color })),
    // The node is mutated in place; `version` marks its changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [node, version],
  );
  const onUserShapes = useCallback(
    (next: Shape[]) => {
      const mapped: TreeShape[] = next.filter((x) => USER_COLORS.includes(x.brush)).map((x) => ({ orig: x.orig, dest: x.dest, color: x.brush as TreeShape['color'] }));
      const st = useBoard.getState();
      if (JSON.stringify(mapped) !== JSON.stringify(nodeAt(st.root, st.path)?.shapes ?? [])) setShapes(mapped);
    },
    [setShapes],
  );

  const opening = useMemo(() => {
    let o: { eco: string; name: string } | undefined;
    for (const n of nodesOn(root, path)) o = openingAt(fenKey(n.fen)) ?? o;
    return o;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, path, version]);

  const subtitle = source.kind === 'game' ? 'from your game' : source.title;

  const stopPractice = () => {
    // The opponent's engine gives its slot back for threat searches; live analysis restarts on its own.
    shutdownEngines();
    usePractice.getState().set({ active: false, thinking: false });
  };
  const startPractice = (elo: number | null) => {
    setPencil(false);
    usePractice.getState().set({ active: true, side: turn === 'white' ? 'w' : 'b', elo });
  };
  const choosePractice = () =>
    showMenu({
      title: `Play from here as ${turn === 'white' ? 'White' : 'Black'}`,
      items: ELO_CHOICES.map((e) => ({ label: e ? `Stockfish, Elo ${e}` : 'Stockfish, full strength', onPress: () => startPractice(e) })),
    });

  const exportPgn = () =>
    void sharePgn(source.title ?? 'Analysis board', treeToPgn(root, headers)).catch((e: Error) => showMessage({ title: 'Could not export the PGN', message: e.message }));

  const more = () => {
    const items: MenuItem[] = [];
    if (source.kind === 'game' && source.gameId) items.push({ label: 'Back to review', onPress: () => nav.navigate('Review', { gameId: source.gameId!, ply: mainlinePly(root, path) }) });
    items.push(
      {
        label: 'New board',
        onPress: () => {
          if (practice.active) stopPractice();
          load(createTree(), { source: { kind: 'scratch' } });
        },
      },
      { label: 'Set up position', onPress: () => nav.navigate('BoardEditor') },
      { label: 'Load FEN or PGN', onPress: () => nav.navigate('LoadPosition') },
      { label: 'Export PGN', onPress: exportPgn },
    );
    if (practice.active) items.push({ label: 'Stop playing', onPress: stopPractice });
    else if (!gameOver) items.push({ label: 'Play from here', onPress: choosePractice });
    items.push({ label: 'Show on the board', onPress: () => nav.navigate('BoardView') });
    if (path.length) items.push({ label: 'Delete this move', onPress: () => useBoard.getState().remove(), destructive: true });
    showMenu({ items });
  };

  const openPanels = (panel?: 'engine' | 'explorer') => nav.navigate('AnalysisPanels', panel ? { panel } : undefined);
  const annotate = (p: Path) => {
    goto(p);
    nav.navigate('MoveNote', { path: p });
  };

  const header = (
    <FrameHeader
      left={
        <View style={s.titleRow}>
          <Text style={s.title}>Board</Text>
          {subtitle ? (
            <Text style={s.subtitle} numberOfLines={1} testID="board-source">
              {subtitle}
            </Text>
          ) : null}
        </View>
      }
    >
      <HeaderButton icon="studies" label="Studies" onPress={() => nav.navigate('Studies')} testID="open-studies" />
      <HeaderButton label="More" onPress={more} testID="more">
        <Icon name="more" color={color.text2} size={24} />
      </HeaderButton>
    </FrameHeader>
  );

  const top = practice.active ? (
    <Strip>
      <Text style={s.stripText} numberOfLines={1} testID="practice-status">
        You play {practice.side === 'w' ? 'White' : 'Black'} · Stockfish {practice.elo ?? 'full strength'}
        {practice.thinking ? ' · thinking' : gameOver ? ' · game over' : ''}
      </Text>
      <View style={s.flex} />
      <Text style={s.stripLink} onPress={stopPractice} accessibilityRole="button" testID="stop-practice">
        Stop
      </Text>
    </Strip>
  ) : (
    <EngineStrip ev={ev} fen={fen} on={view.engine} turn={turn} gameOver={gameOver} onPlay={(u) => play(u)} onLines={() => openPanels('engine')} />
  );

  const place = opening ? `${opening.eco} ${opening.name}` : boardPlace(root.fen, fen);
  const bottom = (
    <Strip>
      <Text style={s.stripMeta} numberOfLines={1} testID="opening">
        {place}
      </Text>
    </Strip>
  );

  const side = frame.mode === 'side';
  const dock = (
    <View style={s.flex}>
      {side && frame.board >= 400 && view.engine && !practice.active && (
        <View style={s.sideEngine}>
          <EnginePanel ev={ev} fen={fen} compact />
        </View>
      )}
      <MoveTree marks={source.marks} onAnnotate={annotate} />
      <View style={s.barRule} />
    </View>
  );

  const canBack = path.length > 0;
  const canForward = !!node.children[0];
  const actions = pencil ? (
    <ActionBar>
      <View style={s.draw}>
        <DrawToolbar pencil={pencil} onPencil={setPencil} brush={brush} onBrush={setBrush} onClear={() => setShapes([])} canClear={!!node.shapes?.length} />
      </View>
      <View style={s.done}>
        <BarButton label="Done" kind="secondary" grow onPress={() => setPencil(false)} testID="pencil-done" />
      </View>
    </ActionBar>
  ) : (
    <ActionBar>
      <View style={s.tools}>
        <BarButton kind="quiet" icon="first" label="First move" onPress={() => goto([])} disabled={!canBack} testID="first" />
        <BarButton kind="quiet" icon="prev" label="Previous move" onPress={() => goto(path.slice(0, -1))} disabled={!canBack} testID="prev" />
        <BarButton kind="quiet" icon="next" label="Next move" onPress={() => node.children[0] && goto([...path, node.children[0].id])} disabled={!canForward} testID="next" />
        <BarButton kind="quiet" icon="last" label="Last move" onPress={() => goto(mainlinePath(root, path))} disabled={!canForward} testID="last" />
        <BarButton kind="quiet" icon="flip" label="Flip board" onPress={() => useBoard.getState().flip()} testID="flip" />
        <BarButton kind="quiet" icon="pencil" label="Draw on the board" onPress={() => setPencil(true)} testID="pencil-on" />
        <BarButton kind="quiet" icon="book" label="Explorer and engine lines" onPress={() => openPanels('explorer')} testID="open-panels" />
      </View>
    </ActionBar>
  );

  return (
    <BoardFrame
      tabBar
      testID="analysis"
      header={header}
      top={top}
      margin={{ kind: 'eval', win: practice.active || !view.evalBar ? undefined : marginWin(ev), orientation }}
      board={(size) => (
        <>
          <Board
            size={size}
            fen={fen}
            orientation={orientation}
            lastMove={node.uci ? [node.uci.slice(0, 2) as Key, node.uci.slice(2, 4) as Key] : undefined}
            check={!!pos?.isCheck()}
            shapes={shapes}
            movable={movable}
            userShapes={userShapes}
            onUserShapes={onUserShapes}
            pencil={pencil}
            pencilBrush={brush}
            coordinates={view.coordinates}
            theme={look.theme}
            pieceSet={look.pieceSet}
          />
          {promo && (
            <PromotionPicker
              dest={promo.to}
              color={turn}
              orientation={orientation}
              size={size}
              theme={look.theme}
              pieceSet={look.pieceSet}
              onPick={(r) => {
                play(`${promo.from}${promo.to}${r}`);
                setPromo(undefined);
              }}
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

/** The engine's best line above the board: tap it to play its move, tap the evaluation for every line. */
function EngineStrip({
  ev,
  fen,
  on,
  turn,
  gameOver,
  onPlay,
  onLines,
}: {
  ev?: LiveEvent;
  fen: string;
  on: boolean;
  turn: 'white' | 'black';
  gameOver: boolean;
  onPlay(uci: string): void;
  onLines(): void;
}) {
  const top = ev?.lines[0];
  if (!on || ev?.terminal) {
    return (
      <Strip>
        <Text style={s.stripText} numberOfLines={1}>
          {ev?.terminal ? terminalText(ev.terminal) : `${turn === 'white' ? 'White' : 'Black'} to move${gameOver ? ' · game over' : ''}`}
        </Text>
      </Strip>
    );
  }
  return (
    <Pressable onPress={() => top?.pvUci[0] && onPlay(top.pvUci[0])} style={({ pressed }) => pressed && s.pressed} accessibilityRole="button" accessibilityHint="Plays the engine's move" testID="engine-strip">
      <Strip>
        <Text style={s.eval} onPress={onLines} accessibilityRole="button" accessibilityLabel={top ? `Evaluation ${formatEval(top)}, show engine lines` : 'Show engine lines'} testID="engine-eval">
          {top ? formatEval(top) : '–'}
        </Text>
        <Text style={s.line} numberOfLines={1}>
          {top ? numberedLine(fen, top.pvUci, 8) : 'Starting the engine'}
        </Text>
        <Text style={s.depth}>{ev ? `d${ev.depth}` : ''}</Text>
      </Strip>
    </Pressable>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingLeft: space(4), flexShrink: 1 },
  title: { fontFamily: font.serifMedium, fontSize: 24, color: color.text },
  subtitle: { fontFamily: font.sans, fontSize: 13, color: color.text3, flexShrink: 1 },
  pressed: { backgroundColor: color.surface },
  eval: { fontFamily: font.monoMedium, fontSize: 15, color: color.text, fontVariant: ['tabular-nums'], minWidth: 44, paddingVertical: space(2) },
  line: { flex: 1, fontFamily: font.mono, fontSize: 13, color: color.text2 },
  depth: { fontFamily: font.mono, fontSize: 11, color: color.text3, fontVariant: ['tabular-nums'] },
  stripText: { flexShrink: 1, fontFamily: font.sans, fontSize: 14, color: color.text2 },
  stripLink: { fontFamily: font.sansMedium, fontSize: 14, color: color.text, paddingVertical: space(2), paddingLeft: space(3) },
  stripMeta: { fontFamily: font.sans, fontSize: 13, color: color.text3, flexShrink: 1 },
  sideEngine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  barRule: { height: StyleSheet.hairlineWidth, backgroundColor: color.rule, marginHorizontal: space(2) },
  tools: { flex: 1, flexDirection: 'row', justifyContent: 'space-between' },
  draw: { flex: 1, alignItems: 'center' },
  done: { width: 96, flexDirection: 'row' },
});
