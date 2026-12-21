import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, type PanGestureConfig } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { chessgroundDests } from 'chessops/compat';
import type { Color, EngineLine } from '@margin/core/types';
import { evalWinWhite } from '@margin/core/maths/winprob';
import { fenKey, tryPositionFromFen } from '@margin/core/chess/position';
import { gotoVariation, playMove, stepVariation, variationFen, type Variation } from '@margin/core/analysis/variation';
import { isError } from '@margin/core/classify/classify';
import { capitalise, formatDate, formatTc } from '@margin/app/lib/format';
import { DrawToolbar, type Key, type Shape, type UserBrush } from '../../board';
import { useBoardLook } from '../../data/appearance';
import { useAnalysis } from '../../analysis/manager';
import { Button, Empty, Rule } from '../../design/components';
import { showMenu, showMessage } from '../../design/sheet';
import { color, font, space } from '../../design/tokens';
import type { ReviewProps, RootStackParams } from '../../navigation/types';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { EvalBar, ExploreStrip, PlayerStrip, ReviewBoard, type Promotion } from './BoardParts';
import { ControlBar, MoveStrip } from './Controls';
import { EvalGraph } from './EvalGraph';
import { ExplorePanel, MovePanel, PanelActions, StatusLine, type PanelRows, type Status } from './MovePanel';
import { RetryMode } from './RetryMode';
import { CHROME, phoneLayout, wideBoardSize } from './layout';
import { shareAnnotatedPgn } from './exportPgn';
import { ideaShapes, moveArrow } from './ideaShapes';
import { useLiveEngine, useLiveEngineOwner } from './liveEngine';
import { clockAt, deepLine, errorPlies as findErrorPlies, materialBalance, resultText } from './logic';
import { useReviewData, type ReviewData } from './useReviewData';

/** Depth the live engine stops at while exploring a line from the game. */
const EXPLORE_DEPTH = 30;
/** Side columns at least this tall show the full graph and three engine lines. */
const TALL_SIDE = 560;

export function ReviewScreen({ route, navigation }: ReviewProps) {
  const { gameId, ply } = route.params;
  const data = useReviewData(gameId);
  useLiveEngineOwner();
  const setTitle = useCallback((title: string) => navigation.setOptions({ title }), [navigation]);
  // iOS 26 pops a screen on a rightward swipe anywhere; here that swipe steps back a move or drags a piece. The edge swipe still goes back.
  useLayoutEffect(() => navigation.setOptions({ fullScreenGestureEnabled: false }), [navigation]);
  if (data === undefined) return <View style={s.root} />;
  if (data === null)
    return (
      <View style={s.root}>
        <Empty title="This game is no longer in your library" />
        <View style={s.missing}>
          <Button label="Back to games" onPress={() => navigation.goBack()} />
        </View>
      </View>
    );
  return <Review key={gameId} data={data} initialPly={ply} request={route.params} setTitle={setTitle} />;
}

/**
 * `request` is the route's params: the report sends the user back here with
 * a new `ply`, and each send is a new object even when the ply is the same.
 */
function Review({ data, initialPly, request, setTitle }: { data: ReviewData; initialPly?: number; request: { ply?: number }; setTitle(t: string): void }) {
  const { game, plies } = data;
  const N = plies.length;
  const look = useBoardLook();
  const insets = useSafeAreaInsets();
  const [dims, setDims] = useState<{ w: number; h: number }>();
  const [cursor, setCursor] = useState(() => Math.max(0, Math.min(N, initialPly ?? 0)));
  // A line the user is trying on the board; undefined while following the game.
  const [explore, setExplore] = useState<Variation>();
  const [promo, setPromo] = useState<Promotion>();
  const [flipped, setFlipped] = useState(false);
  const [showBest, setShowBest] = useState(true);
  const [ideaOn, setIdeaOn] = useState(false);
  const [retry, setRetry] = useState<number>();
  const [pencil, setPencil] = useState(false);
  const [brush, setBrush] = useState<UserBrush>('green');
  const [drawn, setDrawn] = useState<Shape[]>([]);

  const enqueue = useAnalysis((s) => s.enqueue);
  const queued = useAnalysis((s) => s.queue.includes(game.id));
  const failed = useAnalysis((s) => s.errors[game.id]);
  const progress = useAnalysis((s) => (s.currentId === game.id ? s.progress : undefined));
  const evalCount = useAnalysis((s) => (s.currentId === game.id ? s.evals : undefined));

  useLayoutEffect(() => {
    const tc = game.timeClass !== 'unknown' ? `${capitalise(game.timeClass)} ${formatTc(game.timeControl)}` : undefined;
    setTitle(retry !== undefined ? 'Retry mistakes' : [resultText(game.result), tc, formatDate(game.playedAt)].filter(Boolean).join(' · '));
  }, [game, retry, setTitle]);

  // Start the review when an unreviewed game is opened.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || game.analysedAt || data.analysing || queued || failed) return;
    started.current = true;
    enqueue([game.id], { front: true });
  }, [game.analysedAt, game.id, data.analysing, queued, failed, enqueue]);

  const baseOrientation: Color = game.myColor ?? 'w';
  const orientation: 'white' | 'black' = (baseOrientation === 'w') !== flipped ? 'white' : 'black';
  const errorPlies = useMemo(() => findErrorPlies(data.classify?.moves, plies, game.myColor), [data.classify, plies, game.myColor]);

  const jump = useCallback(
    (i: number) => {
      setExplore(undefined);
      setPromo(undefined);
      setCursor(Math.max(0, Math.min(N, i)));
    },
    [N],
  );
  const handled = useRef(request);
  useEffect(() => {
    if (request === handled.current) return;
    handled.current = request;
    if (request.ply === undefined) return;
    setRetry(undefined);
    jump(request.ply);
  }, [request, jump]);

  const keyPlies = useMemo(() => (data.keyMoments?.moments ?? []).map((m) => m.ply).sort((a, b) => a - b), [data.keyMoments]);
  const nextKey = keyPlies.find((p) => p + 1 > cursor);

  useEffect(() => setIdeaOn(false), [cursor]);

  const ply = cursor > 0 ? plies[cursor - 1] : undefined;
  const cls = ply ? data.classify?.moves[cursor - 1] : undefined;
  const fen = ply ? ply.fenAfter : game.initialFen;
  const before = cursor > 0 ? data.evals[cursor - 1] : undefined;

  const boardFen = variationFen(explore, fen);
  const varMove = explore && explore.at > 0 ? explore.moves[explore.at - 1] : undefined;
  const boardPos = useMemo(() => tryPositionFromFen(boardFen), [boardFen]);
  const turn: 'white' | 'black' = boardFen.split(' ')[1] === 'b' ? 'black' : 'white';
  const { event: live, error: liveError } = useLiveEngine(boardFen, !!explore, 1, EXPLORE_DEPTH);
  const liveNow = live && live.fen === boardFen ? live : undefined;
  // Deepest live line seen per position, so a variation move can be compared with the position before it.
  const seen = useRef(new Map<string, { line: EngineLine; depth: number }>());
  useEffect(() => {
    if (!live?.lines[0]) return;
    const k = fenKey(live.fen);
    const prev = seen.current.get(k);
    if (!prev || live.depth >= prev.depth) seen.current.set(k, { line: live.lines[0], depth: live.depth });
  }, [live]);

  useEffect(() => setDrawn([]), [boardFen]);

  const tryMove = useCallback(
    (uci: string) => {
      const r = playMove(explore, { cursor, gameFen: fen, gameNext: plies[cursor]?.uci }, uci);
      if (r.kind === 'game') setCursor((c) => Math.min(N, c + 1));
      else if (r.kind === 'variation') setExplore(r.variation);
    },
    [explore, cursor, fen, plies, N],
  );
  const onBoardMove = useCallback(
    (from: Key, to: Key) => {
      const piece = boardPos?.board.get(from.charCodeAt(0) - 97 + (Number(from[1]) - 1) * 8);
      if (piece?.role === 'pawn' && (to[1] === '8' || to[1] === '1')) setPromo({ from, to, color: turn });
      else tryMove(`${from}${to}`);
    },
    [boardPos, tryMove, turn],
  );
  const movable = useMemo(() => {
    if (!boardPos || boardPos.isEnd() || promo || pencil) return undefined;
    return { color: turn, dests: chessgroundDests(boardPos) as Map<Key, Key[]>, onMove: onBoardMove };
  }, [boardPos, turn, onBoardMove, promo, pencil]);

  const step = useCallback(
    (dir: 1 | -1) => {
      if (explore) {
        if (dir === 1 && explore.at >= explore.moves.length) return;
        setExplore(stepVariation(explore, dir));
      } else {
        const next = cursor + dir;
        if (next < 0 || next > N) return;
        jump(next);
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [explore, cursor, N, jump],
  );

  const facts = ply ? data.explain?.facts[cursor - 1] : undefined;
  const idea = useMemo(() => (ply && facts ? ideaShapes(facts, ply, before, data.evals[cursor]) : []), [ply, facts, before, data.evals, cursor]);
  const shapes = useMemo<Shape[]>(() => {
    if (explore) {
      const best = liveNow?.lines[0]?.pvUci[0];
      return showBest && best ? [moveArrow(best)] : [];
    }
    if (!ply) return [];
    if (ideaOn && idea.length) return idea;
    const best = before?.lines[0]?.pvUci[0];
    if (showBest && best && cls && !cls.isTopMove && cls.cls !== 'book' && cls.cls !== 'forced' && best !== ply.uci) return [moveArrow(best)];
    return [];
  }, [explore, liveNow, ply, before, cls, showBest, ideaOn, idea]);

  // Hold the bar where it was while the engine starts on a new variation position.
  const barWin = useRef<number | undefined>(undefined);
  const liveWin = liveNow?.lines[0]
    ? evalWinWhite({ lines: liveNow.lines } as never)
    : liveNow?.terminal === 'checkmate'
      ? turn === 'white'
        ? 0
        : 100
      : undefined;
  const win = explore ? (liveWin ?? barWin.current) : data.winsWhite[cursor];
  barWin.current = win;

  const status = useMemo<Status | undefined>(() => {
    if (data.analysing) {
      const pct = progress ? Math.round(progress.overall * 100) : 0;
      const label = progress?.label ?? 'Starting';
      const detail = progress?.detail ?? (progress?.passId === 'engine' && evalCount?.total ? `${evalCount.done} of ${evalCount.total} positions` : undefined);
      return { text: `${label}${detail ? ` · ${detail}` : ''} · ${pct}%`, fraction: progress?.overall ?? 0 };
    }
    if (failed) return { text: `Review failed: ${failed}`, action: { label: 'Review again', onPress: () => enqueue([game.id], { front: true }) } };
    if (queued) return { text: 'Waiting for another review to finish' };
    if (!game.analysedAt) return { text: 'This game has not been reviewed yet', action: { label: 'Review game', onPress: () => enqueue([game.id], { front: true }) } };
    return undefined;
  }, [data.analysing, progress, evalCount, failed, queued, game.analysedAt, game.id, enqueue]);

  const retryFromHere = !!(data.complete && cls && isError(cls.cls) && ply && (!game.myColor || ply.color === game.myColor) && errorPlies.length);
  const startRetry = useCallback(
    (at?: number) => {
      setExplore(undefined);
      setPencil(false);
      setRetry(Math.max(0, at === undefined ? 0 : errorPlies.indexOf(at)));
    },
    [errorPlies],
  );

  const playBest = useCallback(() => {
    const best = explore ? liveNow?.lines[0]?.pvUci[0] : data.evals[cursor]?.lines[0]?.pvUci[0];
    if (best) tryMove(best);
  }, [explore, liveNow, data.evals, cursor, tryMove]);

  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const openReport = useCallback(() => nav.navigate('Report', { gameId: data.game.id, ply: cursorRef.current }), [nav, data.game.id]);
  const canReport = data.complete && retry === undefined;
  useLayoutEffect(() => {
    nav.setOptions({
      headerRight: canReport
        ? () => (
            <Pressable onPress={openReport} hitSlop={10} accessibilityRole="button" testID="header-report">
              <Text style={s.headerAction}>Report</Text>
            </Pressable>
          )
        : undefined,
    });
  }, [nav, canReport, openReport]);
  // The board's position, or the line being explored, opens on the analysis board.
  const openInAnalysis = useCallback(() => {
    const game = data.game.id;
    const params = explore
      ? { gameId: game, ply: explore.fromPly, line: explore.moves.map((m) => m.uci), at: explore.at }
      : { gameId: game, ply: cursor };
    nav.navigate('Tabs', { screen: 'Analysis', params });
  }, [data.game.id, explore, cursor, nav]);

  const openMore = useCallback(() => {
    const items: [string, () => void][] = [];
    items.push(['Open in analysis board', openInAnalysis]);
    if (data.complete && errorPlies.length) items.push(['Retry mistakes', () => startRetry(retryFromHere ? cursor - 1 : undefined)]);
    if (data.complete) items.push(['Share annotated PGN', () => void shareAnnotatedPgn(data).catch((e: Error) => showMessage({ title: 'Could not share the PGN', message: e.message }))]);
    items.push([showBest ? 'Hide best move arrow' : 'Show best move arrow', () => setShowBest((v) => !v)]);
    if (explore ? liveNow?.lines[0] : data.evals[cursor]?.lines[0]) items.push([explore ? 'Play the engine’s move' : 'Explore the best move', playBest]);
    showMenu({ items: items.map(([label, onPress]) => ({ label, onPress })) });
  }, [data, errorPlies.length, startRetry, retryFromHere, cursor, showBest, explore, liveNow, playBest, openInAnalysis]);

  const stepRef = useRef(step);
  stepRef.current = step;
  const swipe = usePanGesture(
    useMemo<PanGestureConfig>(
      () => ({
        runOnJS: true,
        activeOffsetX: [-24, 24],
        failOffsetY: [-14, 14],
        onDeactivate: (e) => {
          if (e.translationX <= -48) stepRef.current(1);
          else if (e.translationX >= 48) stepRef.current(-1);
        },
      }),
      [],
    ),
  );

  const classes = useMemo(() => data.classify?.moves.map((m) => m.cls), [data.classify]);
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setDims((d) => (d && d.w === width && d.h === height ? d : { w: width, h: height }));
  };

  if (!dims) return <View style={s.root} onLayout={onLayout} />;
  const wide = dims.w > dims.h;
  const phone = wide ? undefined : phoneLayout(dims.w, dims.h, insets.bottom);
  const chrome = phone?.chrome ?? CHROME;
  const size = phone ? phone.size : wideBoardSize(dims.w, dims.h, { left: insets.left, right: insets.right, bottom: insets.bottom });
  const tallSide = wide && dims.h >= TALL_SIDE;
  const rows: PanelRows = phone
    ? { head: phone.panel.head, gap: phone.panel.gap, type: phone.panel.type, lines: 1 }
    : { head: 24, gap: space(2), type: tallSide ? { fontSize: 19, lineHeight: 26 } : { fontSize: 17, lineHeight: 24 }, lines: tallSide ? 3 : 1 };

  if (retry !== undefined && data.classify && errorPlies.length) {
    return (
      <View style={[s.root, { paddingLeft: insets.left, paddingRight: insets.right }]} onLayout={onLayout}>
        <RetryMode
          data={data}
          plyIndices={errorPlies}
          start={retry}
          orientation={orientation}
          size={size}
          wide={wide}
          stripH={chrome.strip}
          bottomInset={insets.bottom}
          onExit={() => setRetry(undefined)}
        />
      </View>
    );
  }

  const top: Color = orientation === 'white' ? 'b' : 'w';
  const bottom: Color = top === 'w' ? 'b' : 'w';
  const balance = materialBalance(fen);
  const strip = (c: Color) => {
    const p = c === 'w' ? game.white : game.black;
    return (
      <PlayerStrip
        side={c}
        name={p.name}
        rating={p.rating}
        you={game.myColor === c}
        lead={explore ? undefined : c === 'w' ? balance : -balance}
        clock={explore ? undefined : clockAt(game, plies, c, cursor)}
        active={fen.split(' ')[1] === c}
        height={chrome.strip}
      />
    );
  };

  const boardColumn = (
    <View style={{ width: size }}>
      {explore ? <ExploreStrip onExit={() => setExplore(undefined)} height={chrome.strip} /> : strip(top)}
      <EvalBar win={win} line={explore ? liveNow?.lines[0] : data.evals[cursor]?.lines[0]} orientation={orientation} height={chrome.bar} />
      <ReviewBoard
        fen={boardFen}
        orientation={orientation}
        lastMove={
          varMove ? [varMove.uci.slice(0, 2) as Key, varMove.uci.slice(2, 4) as Key] : !explore && ply ? [ply.uci.slice(0, 2) as Key, ply.uci.slice(2, 4) as Key] : undefined
        }
        check={explore ? !!varMove?.check : ply?.isCheck}
        shapes={shapes}
        movable={movable}
        userShapes={drawn}
        onUserShapes={setDrawn}
        pencil={pencil}
        pencilBrush={brush}
        theme={look.theme}
        pieceSet={look.pieceSet}
        size={size}
        glyph={!explore && ply && cls ? { square: ply.uci.slice(2, 4) as Key, cls: cls.cls, id: String(cursor) } : undefined}
        exploring={!!explore}
        promo={promo}
        onPromote={(r) => {
          if (promo) tryMove(`${promo.from}${promo.to}${r}`);
          setPromo(undefined);
        }}
        onPromoCancel={() => setPromo(undefined)}
      />
      {strip(bottom)}
    </View>
  );

  const navRow = (
    <View style={wide ? { width: size } : undefined}>
      {pencil ? (
        <View style={[s.drawRow, { height: chrome.moves }]}>
          <DrawToolbar pencil={pencil} onPencil={setPencil} brush={brush} onBrush={setBrush} onClear={() => setDrawn([])} canClear={drawn.length > 0} />
        </View>
      ) : (
        <MoveStrip plies={plies} classes={classes} cursor={cursor} branched={!!explore} onJump={jump} height={chrome.moves} />
      )}
      <ControlBar
        canBack={explore ? true : cursor > 0}
        canForward={explore ? explore.at < explore.moves.length : cursor < N}
        onFirst={() => jump(0)}
        onPrev={() => step(-1)}
        onNext={() => step(1)}
        onLast={() => jump(N)}
        onFlip={() => setFlipped((f) => !f)}
        pencil={pencil}
        onPencil={() => setPencil((p) => !p)}
        idea={ideaOn && !explore}
        canIdea={!explore && idea.length > 0}
        onIdea={() => setIdeaOn((v) => !v)}
        onMore={openMore}
        height={chrome.controls}
      />
    </View>
  );

  const actionsH = phone ? phone.panel.actions : 36;
  const actions = !explore && (data.complete || retryFromHere) && (
    <View style={{ marginTop: phone ? phone.panel.actionsGap : space(3) }}>
      <PanelActions
        height={actionsH}
        onRetry={retryFromHere ? () => startRetry(cursor - 1) : undefined}
        onNextKey={data.complete && nextKey !== undefined ? () => jump(nextKey + 1) : undefined}
      />
    </View>
  );

  // The move panel: fixed in size, its text fitted to it. Swipe across it to step through the game.
  const movePanel = (
    <GestureDetector gesture={swipe}>
      <View collapsable={false} style={s.flex} testID="review-panel">
        {explore ? (
          <ExplorePanel
            variation={explore}
            fen={boardFen}
            live={liveNow}
            error={liveError}
            before={(explore.at === 1 ? data.evals[explore.fromPly]?.lines[0] : undefined) ?? deepLine(seen.current.get(fenKey(varMove!.fenBefore)))}
            onGoto={(n) => setExplore(gotoVariation(explore, n))}
            rows={rows}
          />
        ) : (
          <MovePanel data={data} cursor={cursor} rows={rows} />
        )}
        {actions}
      </View>
    </GestureDetector>
  );

  if (wide)
    return (
      <View style={[s.root, s.wide, { paddingLeft: insets.left + space(4), paddingRight: insets.right + space(4) }]} onLayout={onLayout}>
        <View>
          {boardColumn}
          {navRow}
        </View>
        <View style={[s.side, { paddingBottom: Math.max(insets.bottom, space(4)) }]}>
          {status && <StatusLine status={status} />}
          {movePanel}
          <Rule style={s.sideRule} />
          {tallSide ? (
            <EvalGraph data={data} cursor={cursor} onJump={jump} height={dims.h >= 720 ? 192 : undefined} />
          ) : (
            <EvalGraph data={data} cursor={cursor} onJump={jump} strip={CHROME.graph} />
          )}
        </View>
      </View>
    );

  const p = phone!.panel;
  return (
    <View style={s.root} onLayout={onLayout}>
      <View style={s.center}>{boardColumn}</View>
      <View style={[s.graphStrip, { height: chrome.graph }]}>
        <EvalGraph data={data} cursor={cursor} onJump={jump} strip={chrome.graph - space(1)} />
      </View>
      {navRow}
      <View style={[s.panel, { paddingTop: p.padTop, paddingBottom: p.padBottom }]}>
        {status && <StatusLine status={status} />}
        {movePanel}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  wide: { flexDirection: 'row', gap: space(6) },
  side: { flex: 1, paddingTop: space(4) },
  sideRule: { marginVertical: space(4) },
  center: { alignItems: 'center' },
  missing: { paddingHorizontal: space(6) },
  graphStrip: { justifyContent: 'center', paddingHorizontal: space(4) },
  panel: { flex: 1, paddingHorizontal: space(4) },
  drawRow: { justifyContent: 'center', alignItems: 'center' },
  headerAction: { fontFamily: font.sansMedium, fontSize: 16, color: color.text },
});
