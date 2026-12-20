import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActionSheetIOS, Alert, AppState, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { chessgroundDests } from 'chessops/compat';
import { addMove, createTree, mainlinePath, nodeAt, nodesOn, treeToPgn, type Path, type Shape as TreeShape } from '@margin/core/analysis/tree';
import { INITIAL_FEN, fenKey, tryPositionFromFen } from '@margin/core/chess/position';
import { openingAt } from '@margin/core/openings/book';
import { evalWinWhite, formatEval } from '@margin/core/maths/winprob';
import type { LiveEvent } from '@margin/core/engine/types';
import { Board, DrawToolbar, PromotionPicker, type Key, type Shape, type UserBrush } from '../../board';
import { Choice } from '../../design/components';
import { Icon } from '../../design/icons';
import { color, font, space } from '../../design/tokens';
import { useBoardLook } from '../../data/appearance';
import { getStore } from '../../data/store';
import type { RootStackParams, TabParams } from '../../navigation/types';
import { playMove, shutdownEngines, useLiveEngine } from './engine';
import { pieceCount, useExplorer, useTablebase, useThreat } from './hooks';
import { AIcon } from './icons';
import { numberedLine } from './logic';
import { sharePgn } from './share';
import { MoveTree } from './MoveTree';
import { AnnotationBar, EnginePanel, ExplorerPanel, TablebasePanel, engineMeta, terminalText } from './panels';
import { ELO_CHOICES, mainlinePly, useBoard, usePractice, useSheets } from './store';
import { saveChapter } from './studies';
import { useView } from './view';

type Nav = NativeStackNavigationProp<RootStackParams>;
type Tab = 'moves' | 'engine' | 'explorer' | 'tablebase';

const EVAL_WHITE = '#D9D4C7';
const USER_COLORS = ['green', 'red', 'blue', 'yellow'];

function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setActive(st === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

let lastTab: Tab = 'moves';
/** The latest practice search; only it may clear the thinking flag. */
let thinkSeq = 0;

export function AnalysisScreen() {
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<TabParams, 'Analysis'>>();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tabBar = useBottomTabBarHeight();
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
  const [pencil, setPencilState] = useState(false);
  const [annotate, setAnnotateState] = useState(false);
  // Drawing and annotating share the row under the board.
  const setPencil = (on: boolean) => {
    setPencilState(on);
    if (on) setAnnotateState(false);
  };
  const setAnnotate = (on: boolean) => {
    setAnnotateState(on);
    if (on) setPencilState(false);
  };
  const [brush, setBrush] = useState<UserBrush>('green');
  const [tab, setTabState] = useState<Tab>(lastTab);
  const setTab = (t: Tab) => {
    lastTab = t;
    setTabState(t);
  };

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
      const plies = await store.plies(gameId);
      const t = createTree(game.initialFen);
      let p: Path = [];
      const mainline: Path[] = [[]];
      for (const pl of plies) {
        const next = addMove(t, p, pl.uci);
        if (!next) break;
        p = next;
        mainline.push(p);
      }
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
        source: { kind: 'game', gameId, title: `${game.white.name} – ${game.black.name}` },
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

  const wide = width > height && width >= 900;
  const tbRelevant = view.tablebase && pieceCount(fen) <= 7 && fen.split(' ')[2] === '-';
  const shownTab: Tab = tab === 'tablebase' && !tbRelevant ? 'moves' : wide && tab === 'engine' ? 'moves' : tab;

  // Live engine and threat are hidden during practice so they don't give the game away.
  const live = useLiveEngine(fen, awake && view.engine && !practice.active, view.lines, view.depthCap);
  const ev = live && live.fen === fen ? live : undefined;
  const threat = useThreat(fen, awake && view.threat && !practice.active);
  const explorer = useExplorer(fen, view.explorerDb, view.explorer && !practice.active && shownTab === 'explorer');
  const tb = useTablebase(fen, tbRelevant && shownTab === 'tablebase');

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
    if (view.arrows && view.engine && ev && !practice.active) {
      ev.lines.slice(1, 3).forEach((l, i) => l.pvUci[0] && out.push({ orig: l.pvUci[0].slice(0, 2) as Key, dest: l.pvUci[0].slice(2, 4) as Key, brush: i === 0 ? 'line2' : 'line3' }));
      const best = ev.lines[0]?.pvUci[0];
      if (best) out.push({ orig: best.slice(0, 2) as Key, dest: best.slice(2, 4) as Key, brush: 'best' });
    }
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

  const title = source.kind === 'chapter' ? (source.title ?? 'Study') : source.kind === 'game' ? (source.title ?? 'Game') : 'Analysis board';
  const meta = opening ? `${opening.eco} ${opening.name}` : fen === INITIAL_FEN ? 'Starting position' : 'Position not in the openings book';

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
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: `Play from here as ${turn === 'white' ? 'White' : 'Black'}`,
        options: [...ELO_CHOICES.map((e) => (e ? `Stockfish, Elo ${e}` : 'Stockfish, full strength')), 'Cancel'],
        cancelButtonIndex: ELO_CHOICES.length,
      },
      (i) => {
        if (i < ELO_CHOICES.length) startPractice(ELO_CHOICES[i]!);
      },
    );

  const exportPgn = () =>
    void sharePgn(source.title ?? title, treeToPgn(root, headers)).catch((e: Error) => Alert.alert('Could not export the PGN', e.message));

  const more = () => {
    const items: { label: string; run(): void; destructive?: boolean }[] = [];
    if (source.kind === 'game' && source.gameId) items.push({ label: 'Back to review', run: () => nav.navigate('Review', { gameId: source.gameId!, ply: mainlinePly(root, path) }) });
    items.push(
      {
        label: 'New board',
        run: () => {
          if (practice.active) stopPractice();
          load(createTree(), { source: { kind: 'scratch' } });
        },
      },
      { label: 'Set up position', run: () => nav.navigate('BoardEditor') },
      { label: 'Load FEN or PGN', run: () => nav.navigate('LoadPosition') },
      { label: 'Export PGN', run: exportPgn },
    );
    if (practice.active) items.push({ label: 'Stop playing', run: stopPractice });
    else if (!gameOver) items.push({ label: 'Play from here', run: choosePractice });
    items.push({ label: 'Show on the board', run: () => nav.navigate('BoardView') });
    if (path.length) items.push({ label: 'Delete this move', run: () => useBoard.getState().remove(), destructive: true });
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options: [...items.map((i) => i.label), 'Cancel'],
        cancelButtonIndex: items.length,
        destructiveButtonIndex: items.findIndex((i) => i.destructive),
      },
      (i) => items[i]?.run(),
    );
  };

  // ---------- Layout ----------

  const header = (
    <View style={s.head}>
      <View style={s.headText}>
        <Text style={s.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={s.meta} numberOfLines={1} testID="opening">
          {meta}
        </Text>
      </View>
      <Pressable onPress={() => nav.navigate('Studies')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Studies" testID="open-studies">
        <AIcon name="studies" color={color.text2} size={22} />
      </Pressable>
      <Pressable onPress={more} hitSlop={10} accessibilityRole="button" accessibilityLabel="More" testID="more">
        <Icon name="more" color={color.text2} size={22} />
      </Pressable>
    </View>
  );

  const controls = (
    <View style={s.controls}>
      <Ctl label="Start" onPress={() => goto([])} disabled={!path.length}>
        <Icon name="first" color={path.length ? color.text2 : color.text3} size={22} />
      </Ctl>
      <Ctl label="Back" onPress={() => goto(path.slice(0, -1))} disabled={!path.length}>
        <Icon name="prev" color={path.length ? color.text2 : color.text3} size={22} />
      </Ctl>
      <Ctl label="Forward" onPress={() => node.children[0] && goto([...path, node.children[0].id])} disabled={!node.children[0]}>
        <Icon name="next" color={node.children[0] ? color.text2 : color.text3} size={22} />
      </Ctl>
      <Ctl label="End" onPress={() => goto(mainlinePath(root, path))} disabled={!node.children[0]}>
        <Icon name="last" color={node.children[0] ? color.text2 : color.text3} size={22} />
      </Ctl>
      <View style={s.grow} />
      <Ctl label="Flip board" onPress={() => useBoard.getState().flip()}>
        <Icon name="flip" color={color.text2} size={22} />
      </Ctl>
      {!wide && (
        <Ctl label="Annotate" onPress={() => setAnnotate(!annotate)} selected={annotate}>
          <AIcon name="annotate" color={annotate ? color.accentInk : color.text2} size={22} />
        </Ctl>
      )}
      <Ctl label="Pencil" onPress={() => setPencil(!pencil)} selected={pencil}>
        <AIcon name="pencil" color={pencil ? color.accentInk : color.text2} size={22} />
      </Ctl>
      <Ctl label="Delete move" onPress={() => useBoard.getState().remove()} disabled={!path.length}>
        <AIcon name="trash" color={path.length ? color.text2 : color.text3} size={22} />
      </Ctl>
    </View>
  );

  const openNote = () => nav.navigate('MoveNote', { path });
  const toolRow = pencil ? (
    <View style={s.drawBar}>
      <DrawToolbar pencil={pencil} onPencil={setPencil} brush={brush} onBrush={setBrush} onClear={() => setShapes([])} canClear={!!node.shapes?.length} />
    </View>
  ) : annotate && !wide && path.length ? (
    <AnnotationBar inline onNote={openNote} />
  ) : null;

  const strip = practice.active ? (
    <View style={s.strip}>
      <Text style={s.stripText} numberOfLines={1} testID="practice-status">
        You play {practice.side === 'w' ? 'White' : 'Black'} · Stockfish {practice.elo ?? 'full strength'}
        {practice.thinking ? ' · thinking' : gameOver ? ' · game over' : ''}
      </Text>
      <Pressable onPress={stopPractice} hitSlop={8} accessibilityRole="button" testID="stop-practice">
        <Text style={s.stripAction}>Stop</Text>
      </Pressable>
    </View>
  ) : (
    <EngineStrip ev={ev} fen={fen} on={view.engine} turn={turn} gameOver={gameOver} onPlay={(u) => play(u)} />
  );

  const tabs: { id: Tab; label: string }[] = [
    { id: 'moves', label: 'Moves' },
    ...(wide ? [] : [{ id: 'engine' as Tab, label: 'Engine' }]),
    { id: 'explorer', label: 'Explorer' },
    ...(tbRelevant ? [{ id: 'tablebase' as Tab, label: 'Tablebase' }] : []),
  ];
  const threatInfo = view.threat ? { text: threat.line && threat.fen ? `${numberedLine(threat.fen, threat.line.pvUci, 4)} (${formatEval(threat.line)})` : undefined, unavailable: threat.unavailable } : undefined;
  const panel: ReactNode =
    shownTab === 'moves' ? (
      <View style={s.grow}>
        <MoveTree />
        {wide && <AnnotationBar onNote={openNote} />}
      </View>
    ) : shownTab === 'engine' ? (
      <ScrollView style={s.grow}>{practice.active ? <Text style={s.hidden}>The engine is hidden while you play.</Text> : <EnginePanel ev={ev} fen={fen} threat={threatInfo} compact />}</ScrollView>
    ) : shownTab === 'explorer' ? (
      <ScrollView style={s.grow}>{practice.active ? <Text style={s.hidden}>The explorer is hidden while you play.</Text> : <ExplorerPanel data={explorer} />}</ScrollView>
    ) : (
      <ScrollView style={s.grow}>{tb !== undefined && <TablebasePanel data={tb} fen={fen} />}</ScrollView>
    );
  const lower = (
    <View style={s.grow}>
      <View style={s.tabs}>
        <Choice label="Panels" value={shownTab} onChange={setTab} items={tabs} />
      </View>
      {panel}
    </View>
  );

  const evalBar = view.evalBar && view.engine ? <EvalBar ev={practice.active ? undefined : ev} withText={wide} /> : null;

  if (wide) {
    const boardSize = Math.floor(Math.min(height - insets.top - tabBar - space(evalBar ? 12 : 8), width * 0.6));
    return (
      <SafeAreaView style={s.root} edges={['top']}>
        <View style={s.wide}>
          <View style={[s.wideBoard, { width: boardSize + space(8) }]}>
            {evalBar && <View style={{ width: boardSize }}>{evalBar}</View>}
            <BoardArea
              size={boardSize}
              fen={fen}
              orientation={orientation}
              lastMove={node.uci}
              check={!!pos?.isCheck()}
              shapes={shapes}
              movable={movable}
              userShapes={userShapes}
              onUserShapes={onUserShapes}
              pencil={pencil}
              brush={brush}
              coordinates={view.coordinates}
              look={look}
              promo={promo}
              turn={turn}
              onPromo={(r) => {
                if (promo) play(`${promo.from}${promo.to}${r}`);
                setPromo(undefined);
              }}
            />
          </View>
          <View style={s.wideSide}>
            {header}
            {controls}
            {toolRow}
            {practice.active ? strip : view.engine ? <EnginePanel ev={ev} fen={fen} threat={threatInfo} /> : strip}
            {lower}
          </View>
        </View>
      </SafeAreaView>
    );
  }

  // Phones keep the board full width; an iPad held upright leaves the panels more room.
  const reserved = 56 + (evalBar ? 8 : 0) + 40 + 48 + (width >= 700 ? 340 : 190);
  const fits = Math.floor(Math.min(width, height - insets.top - tabBar - reserved));
  // A board a few points short of the width looks like a mistake: the scrolling move tree gives way instead.
  const boardSize = width - fits <= 24 ? width : fits;
  return (
    <SafeAreaView style={s.root} edges={['top']}>
      {header}
      {evalBar && <View style={[s.evalWrap, { width: boardSize }]}>{evalBar}</View>}
      <View style={s.center}>
        <BoardArea
          size={boardSize}
          fen={fen}
          orientation={orientation}
          lastMove={node.uci}
          check={!!pos?.isCheck()}
          shapes={shapes}
          movable={movable}
          userShapes={userShapes}
          onUserShapes={onUserShapes}
          pencil={pencil}
          brush={brush}
          coordinates={view.coordinates}
          look={look}
          promo={promo}
          turn={turn}
          onPromo={(r) => {
            if (promo) play(`${promo.from}${promo.to}${r}`);
            setPromo(undefined);
          }}
        />
      </View>
      {toolRow ?? strip}
      {controls}
      {lower}
    </SafeAreaView>
  );
}

function Ctl({ label, onPress, disabled, selected, children }: { label: string; onPress(): void; disabled?: boolean; selected?: boolean; children: ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [s.ctl, pressed && s.ctlPressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      hitSlop={2}
    >
      {children}
    </Pressable>
  );
}

function BoardArea(p: {
  size: number;
  fen: string;
  orientation: 'white' | 'black';
  lastMove?: string;
  check: boolean;
  shapes: Shape[];
  movable?: { color: 'white' | 'black'; dests: Map<Key, Key[]>; onMove(from: Key, to: Key): void };
  userShapes: Shape[];
  onUserShapes(s: Shape[]): void;
  pencil: boolean;
  brush: UserBrush;
  coordinates: boolean;
  look: ReturnType<typeof useBoardLook>;
  promo?: { from: Key; to: Key };
  turn: 'white' | 'black';
  onPromo(r: 'q' | 'r' | 'b' | 'n' | undefined): void;
}) {
  return (
    <View style={{ width: p.size, height: p.size }}>
      <Board
        size={p.size}
        fen={p.fen}
        orientation={p.orientation}
        lastMove={p.lastMove ? [p.lastMove.slice(0, 2) as Key, p.lastMove.slice(2, 4) as Key] : undefined}
        check={p.check}
        shapes={p.shapes}
        movable={p.movable}
        userShapes={p.userShapes}
        onUserShapes={p.onUserShapes}
        pencil={p.pencil}
        pencilBrush={p.brush}
        coordinates={p.coordinates}
        theme={p.look.theme}
        pieceSet={p.look.pieceSet}
      />
      {p.promo && (
        <PromotionPicker
          dest={p.promo.to}
          color={p.turn}
          orientation={p.orientation}
          size={p.size}
          theme={p.look.theme}
          pieceSet={p.look.pieceSet}
          onPick={(r) => p.onPromo(r)}
          onCancel={() => p.onPromo(undefined)}
        />
      )}
    </View>
  );
}

/** White's share of the expected result as a thin bar, with the evaluation beside it. */
function EvalBar({ ev, withText }: { ev?: LiveEvent; withText: boolean }) {
  const line = ev?.lines[0];
  const win = line ? evalWinWhite({ lines: ev!.lines } as never) : 50;
  const share = useSharedValue(win);
  useEffect(() => {
    share.value = withTiming(win, { duration: 500 });
  }, [win, share]);
  const fill = useAnimatedStyle(() => ({ width: `${share.value}%` }));
  return (
    <View style={[s.evalBar, !withText && s.evalBarThin]} accessibilityLabel={line ? `Evaluation ${formatEval(line)}` : 'Evaluation'}>
      <View style={s.evalTrack}>
        <Animated.View style={[s.evalFill, fill]} />
      </View>
      {withText && <Text style={s.evalText}>{line ? formatEval(line) : ''}</Text>}
    </View>
  );
}

/** The top engine line in one row; tap to play its move. */
function EngineStrip({ ev, fen, on, turn, gameOver, onPlay }: { ev?: LiveEvent; fen: string; on: boolean; turn: 'white' | 'black'; gameOver: boolean; onPlay(uci: string): void }) {
  const top = ev?.lines[0];
  if (!on || ev?.terminal) {
    return (
      <View style={s.strip}>
        <Text style={s.stripText} numberOfLines={1}>
          {ev?.terminal ? terminalText(ev.terminal) : `${turn === 'white' ? 'White' : 'Black'} to move${gameOver ? ' · game over' : ''}`}
        </Text>
      </View>
    );
  }
  return (
    <Pressable onPress={() => top?.pvUci[0] && onPlay(top.pvUci[0])} style={({ pressed }) => [s.strip, pressed && s.ctlPressed]} accessibilityRole="button" accessibilityHint="Plays the engine's move" testID="engine-strip">
      <Text style={s.stripEval}>{top ? formatEval(top) : '–'}</Text>
      <Text style={s.stripLine} numberOfLines={1}>
        {top ? numberedLine(fen, top.pvUci, 8) : 'Starting the engine'}
      </Text>
      <Text style={s.stripMeta}>{ev ? engineMeta(ev).split(' · ')[0] : ''}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  grow: { flex: 1 },
  center: { alignItems: 'center' },
  head: { height: 56, flexDirection: 'row', alignItems: 'center', gap: space(5), paddingHorizontal: space(4) },
  headText: { flex: 1, gap: 2 },
  title: { fontFamily: font.serifMedium, fontSize: 22, color: color.text },
  meta: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  evalWrap: { alignSelf: 'center' },
  evalBar: { height: 16, flexDirection: 'row', alignItems: 'center', gap: space(3), paddingHorizontal: space(3) },
  evalBarThin: { height: 8, alignItems: 'flex-start' },
  evalTrack: { flex: 1, height: 4, borderRadius: 2, backgroundColor: color.raised, overflow: 'hidden' },
  evalFill: { height: 4, backgroundColor: EVAL_WHITE },
  evalText: { minWidth: 36, textAlign: 'right', fontFamily: font.mono, fontSize: 12, color: color.text2, fontVariant: ['tabular-nums'] },
  strip: { height: 40, flexDirection: 'row', alignItems: 'center', gap: space(3), paddingHorizontal: space(4) },
  stripEval: { fontFamily: font.monoMedium, fontSize: 15, color: color.text, fontVariant: ['tabular-nums'], minWidth: 44 },
  stripLine: { flex: 1, fontFamily: font.mono, fontSize: 13, color: color.text2 },
  stripMeta: { fontFamily: font.mono, fontSize: 11, color: color.text3, fontVariant: ['tabular-nums'] },
  stripText: { flex: 1, fontFamily: font.sans, fontSize: 14, color: color.text2 },
  stripAction: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  drawBar: { height: 40, alignItems: 'center', justifyContent: 'center' },
  controls: { height: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(2), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  ctl: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  ctlPressed: { backgroundColor: color.surface },
  tabs: { paddingHorizontal: space(4), paddingTop: space(2), paddingBottom: space(1) },
  hidden: { fontFamily: font.sans, fontSize: 14, color: color.text3, padding: space(4) },
  wide: { flex: 1, flexDirection: 'row' },
  wideBoard: { alignItems: 'center', paddingTop: space(4), gap: space(2) },
  wideSide: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: color.rule },
});
