import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { playSound } from '../../lib/sound';
import { moveSound } from '@margin/app/lib/moveSound';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture, type PanGestureConfig } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { chessgroundDests } from 'chessops/compat';
import type { Color, EngineEval, EngineLine, MoveClass } from '@margin/core/types';
import { evalWinWhite } from '@margin/core/maths/winprob';
import { fenKey, tryPositionFromFen } from '@margin/core/chess/position';
import { gotoVariation, playMove, stepVariation, variationFen, type Variation } from '@margin/core/analysis/variation';
import { levelMark } from '@margin/core/level/level';
import { balanceOf } from '@margin/core/positional/balance';
import { isError } from '@margin/core/classify/classify';
import { DrawToolbar, type Key, type Shape, type UserBrush } from '../../board';
import { useBoardLook } from '../../data/appearance';
import { useAnalysis } from '../../analysis/manager';
import { ActionBar, BarButton, BoardFrame, FrameHeader, HeaderButton, useFrame } from '../../design/BoardFrame';
import { Button, Empty } from '../../design/components';
import { Icon } from '../../design/icons';
import { prompt, showMenu, showMessage, type MenuItem } from '../../design/sheet';
import { color, space } from '../../design/tokens';
import type { ReviewProps, RootStackParams } from '../../navigation/types';
import { ExploreStrip, PlayerStrip, ReviewBoard, type Promotion } from './BoardParts';
import { ExploreNote, MoveNote, NoteScroll, StartNote, StatusNote, WhyNote, WhyRow, type Status } from './CoachNote';
import { EvalLine } from './EvalGraph';
import { MoveList } from './MoveList';
import { RetryMode, type Guide } from './RetryMode';
import { useStart } from './useStart';
import { useSettings } from '../../data/settings';
import { shareAnnotatedPgn } from './exportPgn';
import { ideaShapes, moveArrow, whyShapes } from './ideaShapes';
import { startLabel } from '@margin/app/review/start';
import * as Speech from 'expo-speech';
import { composeBubble } from '@margin/core/explain/bubble';
import { speakable } from '@margin/core/explain/speak';
import { readStop, stopsAt } from '@margin/core/guide/guide';
import { buildReport } from '@margin/core/guide/report';
import { readLevel } from '@margin/core/level/rating';
import { formatDate } from '@margin/app/lib/format';
import { saveReport } from '../../data/reports';
import { ShareMoment, type SharedMoment } from './ShareMoment';
import { useThreatText } from './useThreatText';
import { useLiveEngine, useLiveEngineOwner } from './liveEngine';
import { clockAt, deepLine, errorPlies as findErrorPlies, materialBalance, perspectiveOf } from './logic';
import { useRefreshOutdated, useReviewData, type ReviewData } from './useReviewData';

/** Depth the live engine stops at while exploring a line from the game. */
const EXPLORE_DEPTH = 30;
/** Depth at which it can also say why the position is better for one side. */
const WHY_DEPTH = 14;
/** Stepping onto one of these gives a light tap. */
const FELT: ReadonlySet<MoveClass> = new Set(['mistake', 'blunder', 'miss']);

type Nav = NativeStackNavigationProp<RootStackParams>;

export function ReviewScreen({ route, navigation }: ReviewProps) {
  const { gameId, ply } = route.params;
  const data = useReviewData(gameId);
  const insets = useSafeAreaInsets();
  useRefreshOutdated(data);
  useLiveEngineOwner();
  // iOS 26 pops a screen on a rightward swipe anywhere; here that swipe steps back a move or drags a piece. The edge swipe still goes back.
  useLayoutEffect(() => navigation.setOptions({ fullScreenGestureEnabled: false }), [navigation]);
  if (data === undefined) return <View style={s.root} />;
  if (data === null)
    return (
      <View style={[s.root, { paddingTop: insets.top }]}>
        <FrameHeader left={<BackButton onPress={() => navigation.goBack()} />} />
        <Empty title="This game is no longer in your library" />
        <View style={s.missing}>
          <Button label="Back to games" onPress={() => navigation.goBack()} />
        </View>
      </View>
    );
  return <Review key={gameId} data={data} initialPly={ply} request={route.params} />;
}

function BackButton({ onPress, label = 'Back' }: { onPress(): void; label?: string }) {
  return (
    <HeaderButton label={label} onPress={onPress} testID="back">
      <Icon name="back" color={color.text} size={24} />
    </HeaderButton>
  );
}

/**
 * `request` is the route's params: the summary sends the user back here with
 * a new `ply`, and each send is a new object even when the ply is the same.
 */
function Review({ data, initialPly, request }: { data: ReviewData; initialPly?: number; request: { ply?: number; retry?: boolean; guide?: boolean } }) {
  const { game, plies } = data;
  const N = plies.length;
  const look = useBoardLook();
  const nav = useNavigation<Nav>();
  const frame = useFrame();
  const [cursor, setCursor] = useState(() => Math.max(0, Math.min(N, initialPly ?? 0)));
  // A line the user is trying on the board; undefined while following the game.
  const [explore, setExplore] = useState<Variation>();
  const [promo, setPromo] = useState<Promotion>();
  const [flipped, setFlipped] = useState(false);
  const [showBest, setShowBest] = useState(true);
  const [ideaOn, setIdeaOn] = useState(false);
  // "Why is White better?": open for the position on the board, and the point drawn there.
  const [whyAt, setWhyAt] = useState<number>();
  const [retry, setRetry] = useState<number>();
  const [guiding, setGuiding] = useState(false);
  const [sharing, setSharing] = useState<SharedMoment>();
  const [pencil, setPencil] = useState(false);
  const [brush, setBrush] = useState<UserBrush>('green');
  const [drawn, setDrawn] = useState<Shape[]>([]);

  const enqueue = useAnalysis((s) => s.enqueue);
  const queued = useAnalysis((s) => s.queue.includes(game.id));
  const failed = useAnalysis((s) => s.errors[game.id]);
  const progress = useAnalysis((s) => (s.currentId === game.id ? s.progress : undefined));
  const checking = useAnalysis((s) => (s.currentId === game.id ? s.checking : undefined));
  const evalCount = useAnalysis((s) => (s.currentId === game.id ? s.evals : undefined));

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
    if (request.guide) return setGuiding(true);
    setGuiding(false);
    if (request.ply === undefined) return;
    setRetry(undefined);
    jump(request.ply);
  }, [request, jump]);

  const stop = useSettings((x) => readStop(x.values.stopAt));
  // Where Next stops, or every error while the key moments aren't known yet; as positions after the move.
  const keyPositions = useMemo(() => {
    const moves = data.classify?.moves ?? [];
    const moments = data.keyMoments?.moments.map((m) => m.ply) ?? moves.flatMap((m, i) => (isError(m.cls) ? [i] : []));
    return stopsAt(stop, moves, plies.map((p) => p.color), moments, game.myColor).map((p) => p + 1);
  }, [data.keyMoments, data.classify, stop, plies, game.myColor]);
  const nextKey = keyPositions.find((p) => p > cursor);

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

  // One sound for each move that appears, in the game or a line being tried; none for going back.
  const heard = useRef({ cursor, at: explore?.at ?? 0, line: !!explore });
  useEffect(() => {
    const was = heard.current;
    const now = { cursor, at: explore?.at ?? 0, line: !!explore };
    heard.current = now;
    const san = now.line ? (now.at > (was.line ? was.at : 0) ? explore!.moves[now.at - 1]?.san : undefined) : !was.line && now.cursor > was.cursor ? plies[now.cursor - 1]?.san : undefined;
    if (san) void playSound(moveSound(san));
  }, [cursor, explore, plies]);

  const feel = useCallback(
    (to: number) => {
      const c = data.classify?.moves[to - 1]?.cls;
      if (c && FELT.has(c)) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [data.classify],
  );
  // At the end of a line being explored, Next plays the engine's move, so the line unfolds one tap at a time.
  const engineNext = explore && explore.at >= explore.moves.length ? liveNow?.lines[0]?.pvUci[0] : undefined;
  const step = useCallback(
    (dir: 1 | -1) => {
      if (explore) {
        if (dir === 1 && explore.at >= explore.moves.length) {
          if (engineNext) tryMove(engineNext);
          return;
        }
        setExplore(stepVariation(explore, dir));
        return;
      }
      const next = cursor + dir;
      if (next < 0 || next > N) return;
      jump(next);
      if (dir === 1) feel(next);
    },
    [explore, engineNext, tryMove, cursor, N, jump, feel],
  );
  const toNextKey = useCallback(() => {
    if (nextKey === undefined) return;
    jump(nextKey);
    feel(nextKey);
  }, [nextKey, jump, feel]);

  const facts = ply ? data.explain?.facts[cursor - 1] : undefined;
  const idea = useMemo(() => (ply && facts ? ideaShapes(facts, ply, before, data.evals[cursor]) : []), [ply, facts, before, data.evals, cursor]);
  const reader = game.myColor === 'w' ? 'white' : game.myColor === 'b' ? 'black' : undefined;
  const known = explore ? undefined : data.evals[cursor];
  const balance = useMemo(() => {
    const ev = known ?? (liveNow && liveNow.depth >= WHY_DEPTH ? ({ lines: liveNow.lines, terminal: liveNow.terminal } as EngineEval) : undefined);
    return balanceOf(boardFen, ev, reader);
  }, [boardFen, known, liveNow, reader]);
  useEffect(() => setWhyAt(undefined), [boardFen]);
  const threat = useThreatText(boardFen, whyAt === -1, reader);
  const shapes = useMemo<Shape[]>(() => {
    if (whyAt === -1) return typeof threat === 'object' && threat.uci ? [moveArrow(threat.uci, 'threat')] : [];
    if (whyAt !== undefined && balance) return whyShapes([...balance.lines, ...(balance.but ? [balance.but] : [])][whyAt], reader);
    if (explore) {
      const best = liveNow?.lines[0]?.pvUci[0];
      return showBest && best ? [moveArrow(best)] : [];
    }
    if (!ply) return [];
    if (ideaOn && idea.length) return idea;
    const best = before?.lines[0]?.pvUci[0];
    if (showBest && best && cls && !cls.isTopMove && cls.cls !== 'book' && cls.cls !== 'forced' && best !== ply.uci) return [moveArrow(best)];
    return [];
  }, [explore, liveNow, ply, before, cls, showBest, ideaOn, idea, whyAt, balance, reader, threat]);

  // Hold the margin where it was while the engine starts on a new variation position.
  const heldWin = useRef<number | undefined>(undefined);
  const liveWin = liveNow?.lines[0]
    ? evalWinWhite({ lines: liveNow.lines } as never)
    : liveNow?.terminal === 'checkmate'
      ? turn === 'white'
        ? 0
        : 100
      : undefined;
  const win = explore ? (liveWin ?? heldWin.current) : data.winsWhite[cursor];
  heldWin.current = win;

  const status = useMemo<Status | undefined>(() => {
    if (data.analysing) {
      const label = progress?.label ?? 'Starting the review';
      const detail = progress?.detail ?? (progress?.passId === 'engine' && evalCount?.total ? `${evalCount.done} of ${evalCount.total} positions` : undefined);
      const pct = progress ? Math.round(progress.overall * 100) : 0;
      return { text: `${label}${detail ? ` · ${detail}` : ''} · ${pct}%`, fraction: progress?.overall ?? 0 };
    }
    if (failed) return { text: `The review failed: ${failed}`, action: { label: 'Review again', onPress: () => enqueue([game.id], { front: true }) } };
    if (queued) return { text: 'Waiting for another review to finish' };
    if (!game.analysedAt) return { text: 'This game has not been reviewed yet', action: { label: 'Review the game', onPress: () => enqueue([game.id], { front: true }) } };
    return undefined;
  }, [data.analysing, progress, evalCount, failed, queued, game.analysedAt, game.id, enqueue]);

  const canRetryHere = !!(data.complete && cls && isError(cls.cls) && ply && (!game.myColor || ply.color === game.myColor) && errorPlies.length);
  const startRetry = useCallback(
    (at?: number) => {
      setExplore(undefined);
      setPencil(false);
      setRetry(Math.max(0, at === undefined ? 0 : errorPlies.indexOf(at)));
    },
    [errorPlies],
  );
  // Opened with "Retry N mistakes": straight into the first one, once.
  const retryAsked = useRef(false);
  useEffect(() => {
    if (!request.retry || retryAsked.current || !data.complete || !errorPlies.length) return;
    retryAsked.current = true;
    startRetry();
  }, [request.retry, data.complete, errorPlies.length, startRetry]);

  const { start, saveMoment } = useStart(data);
  const tryFirst = useSettings((x) => x.values.tryFirst !== false);
  const guide = useMemo<Guide | undefined>(
    () => start && { finer: start.finer, tryFirst, takeaway: start.takeaway, rest: start.rest, onMoment: saveMoment },
    [start, tryFirst, saveMoment],
  );
  // A review being redone ends what was going through the old one.
  const wasComplete = useRef(data.complete);
  useEffect(() => {
    if (wasComplete.current && !data.complete) setGuiding(false);
    wasComplete.current = data.complete;
  }, [data.complete]);
  // Opened from the summary: straight into the guided moments.
  useEffect(() => {
    if (request.guide) setGuiding(true);
    // Only when the screen opens; later requests are handled above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playBest = useCallback(() => {
    const best = explore ? liveNow?.lines[0]?.pvUci[0] : data.evals[cursor]?.lines[0]?.pvUci[0];
    if (best) tryMove(best);
  }, [explore, liveNow, data.evals, cursor, tryMove]);

  // Pushed over the review, so coming back keeps its place; the summary pops back to it.
  const openSummary = useCallback(() => nav.push('Summary', { gameId: game.id }), [nav, game.id]);

  // A position (or the line being explored) opens on the analysis board.
  const openInAnalysis = useCallback(
    (at?: number) => {
      const params =
        explore && at === undefined
          ? { gameId: game.id, ply: explore.fromPly, line: explore.moves.map((m) => m.uci), at: explore.at }
          : { gameId: game.id, ply: at ?? cursor };
      nav.navigate('Tabs', { screen: 'Analysis', params });
    },
    [game.id, explore, cursor, nav],
  );

  const bubble = useMemo(() => (facts && ply ? composeBubble(facts, { perspective: perspectiveOf(game.myColor, ply.color), lastBook: data.opening?.lastBookPly === cursor - 1 }) : undefined), [facts, ply, game.myColor, data.opening?.lastBookPly, cursor]);
  const aloud = useSettings((x) => x.values.readAloud === true);
  const spoken = aloud && !explore && retry === undefined && !guiding && bubble ? `${bubble.headline}. ${bubble.sentence}` : undefined;
  useEffect(() => {
    if (!spoken) return;
    // A moment's pause, so stepping quickly through moves stays quiet.
    const t = setTimeout(() => Speech.speak(speakable(spoken), { language: 'en' }), 350);
    return () => {
      clearTimeout(t);
      void Speech.stop();
    };
  }, [spoken]);

  const endShare = useCallback(() => setSharing(undefined), []);
  const share = () => {
    if (!ply || !bubble) return;
    const best = before?.lines[0]?.pvUci[0];
    setSharing({
      fen: ply.fenAfter,
      orientation,
      lastMove: [ply.uci.slice(0, 2) as Key, ply.uci.slice(2, 4) as Key],
      shapes: cls && isError(cls.cls) && best && best !== ply.uci ? [moveArrow(best)] : [],
      headline: bubble.headline,
      text: bubble.sentence,
      caption: `${game.white.name} – ${game.black.name}${game.playedAt ? ` · ${formatDate(game.playedAt, true)}` : ''}`,
    });
  };
  const looksWrong = async () => {
    if (!ply || !bubble || !cls) return;
    const report = (note?: string) =>
      saveReport(buildReport({ game, ply, index: cursor - 1, text: `${bubble.headline}. ${bubble.sentence}`, classification: cls, before, after: data.evals[cursor], level: readLevel(useSettings.getState().values.level), note }));
    // Saved at once; the note is extra.
    await report();
    const note = await prompt({ title: 'Saved', message: 'You’ll find it in You → Reports. What’s wrong with it? (optional)', placeholder: 'It says I lost a pawn, but…' });
    if (note) await report(note);
  };

  const openMore = () => {
    const items: MenuItem[] = [
      { label: 'Flip board', onPress: () => setFlipped((f) => !f) },
      { label: 'Draw on the board', onPress: () => setPencil(true) },
    ];
    if (!explore && idea.length) items.push({ label: ideaOn ? 'Hide the idea' : 'Show the idea', onPress: () => setIdeaOn((v) => !v) });
    items.push({ label: showBest ? 'Hide best move arrow' : 'Show best move arrow', onPress: () => setShowBest((v) => !v) });
    if (explore ? liveNow?.lines[0] : data.evals[cursor]?.lines[0]) items.push({ label: explore ? 'Play the engine’s move' : 'Explore the best move', onPress: playBest });
    items.push({ label: 'Open in analysis board', onPress: () => openInAnalysis() });
    if (start?.moments.length) items.push({ label: startLabel(start), onPress: () => setGuiding(true) });
    if (data.complete && errorPlies.length) items.push({ label: 'Retry mistakes', onPress: () => startRetry(canRetryHere ? cursor - 1 : undefined) });
    if (!explore && bubble) items.push({ label: 'Share this moment as a picture', onPress: share });
    if (!explore && bubble && cls) items.push({ label: 'This looks wrong', onPress: () => void looksWrong() });
    if (data.complete)
      items.push({
        label: 'Share annotated PGN',
        onPress: () => void shareAnnotatedPgn(data).catch((e: Error) => showMessage({ title: 'Could not share the PGN', message: e.message })),
      });
    if (data.complete) items.push({ label: 'Game summary', onPress: openSummary });
    showMenu({ items });
  };

  const holdMove = useCallback(
    (at: number) => {
      const p = plies[at - 1]!;
      const c = data.classify?.moves[at - 1]?.cls;
      const items: MenuItem[] = [{ label: 'Open in analysis board', onPress: () => openInAnalysis(at) }];
      if (data.complete && c && isError(c) && (!game.myColor || p.color === game.myColor)) items.push({ label: 'Retry this move', onPress: () => startRetry(at - 1) });
      showMenu({ title: `${p.moveNumber}${p.color === 'w' ? '.' : '…'} ${p.san}`, items });
    },
    [plies, data.classify, data.complete, game.myColor, openInAnalysis, startRetry],
  );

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
  const marks = useMemo(() => data.classify?.moves.map((m, i) => levelMark(m, plies[i]!.color, game.myColor)), [data.classify, plies, game.myColor]);

  if (guiding && data.complete && guide && start?.moments.length)
    return (
      <RetryMode
        key="guide"
        data={data}
        plyIndices={start.moments}
        start={0}
        orientation={orientation}
        guide={guide}
        onExit={() => {
          setGuiding(false);
          jump(start.moments[0]! + 1);
        }}
      />
    );
  if (retry !== undefined && data.classify && errorPlies.length)
    return <RetryMode data={data} plyIndices={errorPlies} start={retry} orientation={orientation} onExit={() => setRetry(undefined)} />;

  const top: Color = orientation === 'white' ? 'b' : 'w';
  const bottom: Color = top === 'w' ? 'b' : 'w';
  const lead = materialBalance(fen);
  const strip = (c: Color) => {
    const p = c === 'w' ? game.white : game.black;
    return (
      <PlayerStrip
        side={c}
        name={p.name}
        rating={p.rating}
        you={game.myColor === c}
        lead={explore ? undefined : c === 'w' ? lead : -lead}
        clock={explore ? undefined : clockAt(game, plies, c, cursor)}
      />
    );
  };

  const side = frame.mode === 'side';
  const why = balance && !data.analysing ? { question: balance.question, onPress: () => setWhyAt(0) } : undefined;
  const note = whyAt !== undefined && balance ? (
    <WhyNote balance={balance} at={whyAt} threat={threat} onPoint={setWhyAt} onThreat={() => setWhyAt(-1)} onClose={() => setWhyAt(undefined)} />
  ) : explore ? (
    <ExploreNote
      why={why && <WhyRow {...why} />}
      variation={explore}
      fen={boardFen}
      live={liveNow}
      error={liveError}
      before={(explore.at === 1 ? data.evals[explore.fromPly]?.lines[0] : undefined) ?? deepLine(seen.current.get(fenKey(varMove!.fenBefore)))}
      onGoto={(n) => setExplore(gotoVariation(explore, n))}
    />
  ) : status && (data.analysing || !ply || !data.explain) ? (
    <StatusNote status={status} />
  ) : ply ? (
    <MoveNote data={data} cursor={cursor} why={why} lines={side && frame.board >= 480 ? 3 : 1} onRetry={canRetryHere ? () => startRetry(cursor - 1) : undefined} />
  ) : (
    <StartNote data={data} />
  );

  const atEnd = !explore && cursor >= N;
  const graph = <EvalLine data={data} height={side ? 72 : 28} cursor={cursor} onJump={jump} testID="eval-line" />;
  const bar = pencil ? (
    <ActionBar>
      <View style={s.draw}>
        <DrawToolbar pencil={pencil} onPencil={setPencil} brush={brush} onBrush={setBrush} onClear={() => setDrawn([])} canClear={drawn.length > 0} />
      </View>
      <View style={s.done}>
        <BarButton label="Done" kind="secondary" grow onPress={() => setPencil(false)} testID="pencil-done" />
      </View>
    </ActionBar>
  ) : (
    <ActionBar>
      <BarButton label="Previous move" icon="prev" onPress={() => step(-1)} disabled={!explore && cursor === 0} testID="prev" />
      {atEnd && data.complete ? (
        <BarButton label="Game summary" kind="primary" grow onPress={openSummary} testID="summary" />
      ) : (
        <BarButton label="Next" kind="primary" grow onPress={() => step(1)} disabled={explore ? explore.at >= explore.moves.length && !engineNext : cursor >= N} testID="next" />
      )}
      <BarButton label="Next key moment" icon="skip" onPress={toNextKey} disabled={nextKey === undefined} testID="next-key" />
    </ActionBar>
  );
  // Beside the text there is room for the graph over the buttons, which leaves the text the full height.
  const actions = frame.actionsBeside ? (
    <>
      <View style={s.graphBeside}>{graph}</View>
      {bar}
    </>
  ) : (
    bar
  );

  return (
    <>
    <BoardFrame
      tabBar={false}
      testID="review"
      header={
        <View style={s.header}>
          <BackButton onPress={() => nav.goBack()} />
          <MoveList plies={plies} classes={classes} checking={checking} marks={marks} cursor={cursor} branched={!!explore} onJump={jump} onHold={holdMove} />
          <HeaderButton label="More" onPress={openMore} testID="more">
            <Icon name="more" color={color.text2} size={24} />
          </HeaderButton>
        </View>
      }
      top={explore ? <ExploreStrip onExit={() => setExplore(undefined)} /> : strip(top)}
      margin={{ kind: 'eval', win, orientation }}
      board={(size) => (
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
      )}
      bottom={strip(bottom)}
      dock={
        <View style={[s.dock, side && s.dockSide]}>
          {!frame.actionsBeside && graph}
          <GestureDetector gesture={swipe}>
            <View collapsable={false} style={[s.note, frame.actionsBeside && s.noteBeside]} testID="review-note">
              <NoteScroll key={whyAt !== undefined ? 'why' : explore ? 'explore' : `${cursor}`}>{note}</NoteScroll>
            </View>
          </GestureDetector>
        </View>
      }
      actions={actions}
    />
      {sharing && <ShareMoment moment={sharing} onDone={endShare} />}
    </>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  missing: { paddingHorizontal: space(6) },
  header: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(1) },
  dock: { flex: 1, paddingHorizontal: space(4), paddingTop: space(1) },
  dockSide: { paddingHorizontal: 0, paddingTop: space(2) },
  note: { flex: 1, marginTop: space(3) },
  noteBeside: { marginTop: 0 },
  graphBeside: { flex: 1, paddingHorizontal: space(3), paddingTop: space(1) },
  draw: { flex: 1, alignItems: 'center' },
  done: { width: 96, flexDirection: 'row' },
});
