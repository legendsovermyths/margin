import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playSound } from '../../lib/sound';
import { moveSound } from '@margin/app/lib/moveSound';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { chessgroundDests } from 'chessops/compat';
import { addMove, bookmarks, createTree, mainlinePath, moveNumberOf, nodeAt, nodesOn, treeToPgn, type Path, type Shape as TreeShape } from '@margin/core/analysis/tree';
import { fenKey, tryPositionFromFen } from '@margin/core/chess/position';
import { openingAt } from '@margin/core/openings/book';
import { evalWinWhite, formatEval } from '@margin/core/maths/winprob';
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
import { useComparison, useExplanation } from '@margin/app/analysis/explain';
import { numbered, playHere, useShown } from '@margin/app/analysis/shown';
import { ideaShapes, moveArrow } from '../review/ideaShapes';
import { goalResult, practiseView, usePractise, type PlayGoal } from '@margin/app/analysis/practise';
import { closerShapes, inspectAt, knownEval, touchText, useCloser, useLineGraph, type LineGraph } from '@margin/app/analysis/tools';
import { WinLine } from '../review/EvalGraph';
import { useExplainEngine } from './explainEngine';
import { PractiseBar, PractiseNote, PractiseStrip, choosePractise } from './PractiseNote';
import { CompareNote, ExplainNote } from './ExplainNote';
import { MoveTree } from './MoveTree';
import { EnginePanel, terminalText } from './panels';
import { keepPreview, mainlinePly, undoStep, useBoard, useLive, useMode, usePractice, usePreview, useSheets } from './store';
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
  const canUndo = useBoard((st) => st.history.past.length > 0);
  const canRedo = useBoard((st) => st.history.future.length > 0);
  const pinned = usePreview((st) => st.pinned);
  const leavePreview = usePreview((st) => st.clear);
  const { mode: tab, set: setMode } = useMode();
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
      if (params.playOn) usePractice.getState().set({ active: true, side: game.myColor ?? 'w', elo: params.playOn.elo, goal: 'win', thinking: false });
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

  // Everything that could give the game away is off during practice.
  const session = usePractise((st) => st.session);
  const practising = useMemo(() => practiseView(session), [session]);
  const mode = practice.active ? 'explore' : practising ? 'practise' : tab;
  const exploring = mode === 'explore' && !practice.active;
  const live = useLiveEngine(fen, awake && exploring && view.engine, view.lines, view.depthCap);
  const ev = live && live.fen === fen ? live : undefined;
  const threat = useThreat(fen, awake && exploring && view.threat);

  // A previewed line shows on the board; the tree and the engine stay where they are.
  const shown = useShown(mode === 'understand');
  const { preview, subject, comparing } = shown;
  const boardFen = practising?.fen ?? shown.fen;
  const boardPos = useMemo(() => tryPositionFromFen(boardFen), [boardFen]);
  const engine = useExplainEngine(awake);
  const comparison = useComparison(comparing, engine);
  const compared = comparing && subject?.fen === comparing.fen ? comparison.results[subject.uci] : undefined;
  const graph = useLineGraph(engine, view.lineGraph && exploring);
  const explanation = useExplanation(shown.subjectFen, subject, mode === 'understand' && !comparing ? engine : undefined);
  const explained = explanation.status === 'ready' ? explanation : undefined;

  // The panels sheet reads what the engines see from here.
  const heard = useRef(path.length);
  useEffect(() => {
    const deeper = path.length > heard.current;
    heard.current = path.length;
    if (deeper && node.san) void playSound(moveSound(node.san));
  }, [path, node]);
  useEffect(() => useLive.setState({ ev, threat }), [ev, threat]);
  useEffect(() => () => useLive.setState({ ev: undefined, threat: {} }), []);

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

  const playOn = useCallback(
    (uci: string) => (usePractise.getState().session ? usePractise.getState().play(uci, engine) : playHere(uci, shown)),
    [engine, shown],
  );
  const onMove = useCallback(
    (from: Key, to: Key) => {
      const piece = boardPos?.board.get(from.charCodeAt(0) - 97 + (Number(from[1]) - 1) * 8);
      if (piece?.role === 'pawn' && (to[1] === '8' || to[1] === '1')) {
        setPromo({ from, to });
        return;
      }
      playOn(`${from}${to}`);
    },
    [boardPos, playOn],
  );

  const movable = useMemo(() => {
    if (!boardPos || boardPos.isEnd() || boardPos.isInsufficientMaterial() || engineTurn || (practising && !practising.open)) return undefined;
    return { color: boardPos.turn, dests: chessgroundDests(boardPos) as Map<Key, Key[]>, onMove };
  }, [boardPos, engineTurn, onMove, practising]);

  const closer = useCloser(boardFen, view, !practising && !practice.active && !comparing);
  const onTap = useCallback((square: Key) => inspectAt(boardFen, square), [boardFen]);

  const shapes = useMemo<Shape[]>(() => {
    const out = closerShapes(closer) as Shape[];
    // A picked piece has the board to itself.
    if (closer.inspection) return out;
    if (practising) {
      const e = practising.session.explanation;
      return e ? ideaShapes(e.facts, e, e.before, e.after) : out;
    }
    if (comparing && shown.fen === comparing.fen) return comparing.moves.map((u) => moveArrow(u, 'explorer'));
    const about = comparing ? compared : explained?.move;
    if (mode === 'understand') return about ? [...out, ...ideaShapes(about.facts, about, about.before, about.after)] : out;
    if (preview) return out;
    // The engine's move, as Review shows the better move; its other lines are in the panels sheet.
    const best = view.arrows && view.engine && !practice.active ? ev?.lines[0]?.pvUci[0] : undefined;
    if (best) out.push({ orig: best.slice(0, 2) as Key, dest: best.slice(2, 4) as Key, brush: 'better' });
    if (view.threat && threat.line?.pvUci[0] && threat.fen && !practice.active) {
      const u = threat.line.pvUci[0];
      out.push({ orig: u.slice(0, 2) as Key, dest: u.slice(2, 4) as Key, brush: 'threat' });
    }
    return out;
  }, [view.arrows, view.engine, view.threat, ev, threat, practice.active, mode, comparing, compared, explained, shown.fen, preview, practising, closer]);

  const userShapes = useMemo<Shape[]>(
    () => (preview || practising ? [] : (node.shapes ?? []).map((sh) => ({ orig: sh.orig as Key, dest: sh.dest as Key | undefined, brush: sh.color }))),
    [node, preview, practising],
  );
  const onUserShapes = useCallback(
    (next: Shape[]) => {
      if (usePreview.getState().pinned || usePractise.getState().session) return;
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
  const startPractice = (elo: number | null, goal: PlayGoal) => {
    leavePreview();
    setPencil(false);
    usePractice.getState().set({ active: true, side: turn === 'white' ? 'w' : 'b', elo, goal });
  };
  const practise = () => {
    setPencil(false);
    choosePractise({ gameOver, onPlay: startPractice });
  };
  const played = practice.active ? goalResult(fen, practice.side, practice.goal) : undefined;

  const exportPgn = () =>
    void sharePgn(source.title ?? 'Analysis board', treeToPgn(root, headers, knownEval)).catch((e: Error) => showMessage({ title: 'Could not export the PGN', message: e.message }));

  const openBookmarks = () =>
    showMenu({
      title: 'Bookmarks',
      items: bookmarks(root).map((b) => {
        const { n, white } = moveNumberOf(b.node, root.fen);
        const move = `${n}${white ? '.' : '…'} ${b.node.san}`;
        return { label: b.title ? `${move}  ${b.title}` : move, onPress: () => goto(b.path) };
      }),
    });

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
    else items.push({ label: 'Practise', onPress: practise });
    if (view.bookmarks && !practice.active && bookmarks(root).length) items.push({ label: 'Bookmarks', onPress: openBookmarks });
    items.push({ label: 'Show on the board', onPress: () => nav.navigate('BoardView') });
    if (canRedo) items.push({ label: 'Redo', onPress: () => useBoard.getState().redo() });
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
      {!practising && (
        <>
          {canUndo && <HeaderButton icon="undo" label="Undo" onPress={() => undoStep(practice.active ? practice.side : undefined)} testID="undo" />}
          <HeaderButton icon="studies" label="Studies" onPress={() => nav.navigate('Studies')} testID="open-studies" />
          <HeaderButton label="More" onPress={more} testID="more">
            <Icon name="more" color={color.text2} size={24} />
          </HeaderButton>
        </>
      )}
    </FrameHeader>
  );

  const top = practising ? (
    <PractiseStrip view={practising} />
  ) : practice.active ? (
    <Strip>
      <Text style={s.stripText} numberOfLines={1} testID="practice-status">
        {played ?? `You play ${practice.side === 'w' ? 'White' : 'Black'}${practice.goal === 'win' ? ' to win' : practice.goal === 'hold' ? ' to hold' : ''} · Stockfish ${practice.elo ?? 'full strength'}${practice.thinking ? ' · thinking' : ''}`}
      </Text>
      <View style={s.flex} />
      <Text style={s.stripLink} onPress={stopPractice} accessibilityRole="button" testID="stop-practice">
        Stop
      </Text>
    </Strip>
  ) : pinned ? (
    <Strip>
      <Text style={s.stripText} numberOfLines={1} testID="preview">
        Preview <Text style={s.previewMove}>{shown.move ? numbered(shown.move.fenBefore, shown.move.san) : ''}</Text>
      </Text>
      <View style={s.flex} />
      <Text style={s.stripLink} onPress={keepPreview} accessibilityRole="button" testID="keep-line">
        Keep line
      </Text>
      <Text style={s.stripLink} onPress={leavePreview} accessibilityRole="button" testID="leave-preview">
        Back
      </Text>
    </Strip>
  ) : (
    <EngineStrip ev={ev} fen={fen} on={view.engine && exploring} turn={turn} gameOver={gameOver} onPlay={(u) => play(u)} onLines={() => openPanels('engine')} />
  );

  const place = opening ? `${opening.eco} ${opening.name}` : boardPlace(root.fen, fen);
  const bottom = (
    <Strip>
      {closer.inspection ? (
        <Text style={s.closer} numberOfLines={1} testID="closer">
          <Text style={s.closerPiece}>{closer.inspection.name}</Text> {closer.inspection.verdict}
          <Text style={s.closerMore}>{`   ${touchText(closer.inspection)}`}</Text>
        </Text>
      ) : closer.highlights ? (
        <Text style={s.closer} numberOfLines={1} testID="closer">
          {closer.highlights.text}
        </Text>
      ) : (
        <>
          <Text style={s.stripMeta} numberOfLines={1} testID="opening">
            {practising ? '' : place}
          </Text>
          <View style={s.flex} />
        </>
      )}
      {!practice.active && !practising && (
        <Text style={s.stripLink} onPress={() => setMode(mode === 'understand' ? 'explore' : 'understand')} accessibilityRole="button" testID="why">
          {mode === 'understand' ? 'Moves' : 'Why?'}
        </Text>
      )}
    </Strip>
  );

  const side = frame.mode === 'side';
  const dock = (
    <View style={s.flex}>
      {side && frame.board >= 400 && view.engine && exploring && (
        <View style={s.sideEngine}>
          <EnginePanel ev={ev} fen={fen} compact />
        </View>
      )}
      {practising ? (
        <PractiseNote view={practising} />
      ) : comparing ? (
        <CompareNote set={comparing} comparison={comparison} boardFen={shown.subjectFen} current={shown.comparedMove} />
      ) : mode === 'understand' ? (
        <ExplainNote shown={shown} explanation={explanation} />
      ) : (
        <>
          {graph && <GraphLine graph={graph} onJump={goto} />}
          <MoveTree marks={source.marks} onAnnotate={annotate} />
        </>
      )}
      <View style={s.barRule} />
    </View>
  );

  const lastUci = practising ? practising.lastUci : (shown.move?.uci ?? node.uci);
  const boardSide = practising?.session.orientation ?? orientation;
  const understood = comparing ? (shown.subjectFen === comparing.fen ? Object.values(comparison.results)[0]?.before : compared?.after) : explained?.position;
  const understoodWin = understood ? evalWinWhite(understood) : undefined;
  const canBack = !!pinned || path.length > 0;
  const canForward = pinned ? pinned.at < pinned.ucis.length : !!node.children[0];
  const step = usePreview.getState().step;
  const actions = practising ? (
    <PractiseBar view={practising} engine={engine} />
  ) : pencil ? (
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
        <BarButton kind="quiet" icon="first" label="First move" onPress={() => (leavePreview(), goto([]))} disabled={!canBack} testID="first" />
        <BarButton kind="quiet" icon="prev" label="Previous move" onPress={() => (pinned ? step(-1) : goto(path.slice(0, -1)))} disabled={!canBack} testID="prev" />
        <BarButton kind="quiet" icon="next" label="Next move" onPress={() => (pinned ? step(1) : node.children[0] && goto([...path, node.children[0].id]))} disabled={!canForward} testID="next" />
        <BarButton kind="quiet" icon="last" label="Last move" onPress={() => goto(mainlinePath(root, path))} disabled={!!pinned || !node.children[0]} testID="last" />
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
      margin={{ kind: 'eval', win: practice.active || practising || !view.evalBar ? undefined : mode === 'understand' ? understoodWin : marginWin(ev), orientation: boardSide }}
      board={(size) => (
        <>
          <Board
            size={size}
            fen={boardFen}
            orientation={boardSide}
            lastMove={lastUci ? [lastUci.slice(0, 2) as Key, lastUci.slice(2, 4) as Key] : undefined}
            check={!!boardPos?.isCheck()}
            shapes={shapes}
            movable={movable}
            userShapes={userShapes}
            onUserShapes={onUserShapes}
            onTap={view.inspect ? onTap : undefined}
            pencil={pencil && !practising}
            pencilBrush={brush}
            coordinates={view.coordinates}
            theme={look.theme}
            pieceSet={look.pieceSet}
          />
          {promo && (
            <PromotionPicker
              dest={promo.to}
              color={boardPos?.turn ?? turn}
              orientation={boardSide}
              size={size}
              theme={look.theme}
              pieceSet={look.pieceSet}
              onPick={(r) => {
                playOn(`${promo.from}${promo.to}${r}`);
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

/** The evaluation along the line, above its moves: tap it or slide along it. */
function GraphLine({ graph, onJump }: { graph: LineGraph; onJump(path: Path): void }) {
  const { points, at } = graph;
  const wins = useMemo(() => points.map((p) => p.win), [points]);
  return (
    <View style={s.graph}>
      <WinLine
        wins={wins}
        height={28}
        cursor={at}
        onJump={(i) => onJump(points[i]!.path)}
        describe={(i) => `${points[i]!.label}${points[i]!.evalText ? `, ${points[i]!.evalText}` : ''}`}
        testID="line-graph"
      />
    </View>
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
  previewMove: { fontFamily: font.mono, color: color.text },
  stripMeta: { fontFamily: font.sans, fontSize: 13, color: color.text3, flexShrink: 1 },
  closer: { flex: 1, fontFamily: font.sans, fontSize: 13, color: color.text },
  closerPiece: { fontFamily: font.mono },
  closerMore: { color: color.text3 },
  graph: { paddingHorizontal: space(5), paddingTop: space(2) },
  sideEngine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  barRule: { height: StyleSheet.hairlineWidth, backgroundColor: color.rule, marginHorizontal: space(2) },
  tools: { flex: 1, flexDirection: 'row', justifyContent: 'space-between' },
  draw: { flex: 1, alignItems: 'center' },
  done: { width: 96, flexDirection: 'row' },
});
