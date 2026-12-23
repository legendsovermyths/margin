import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { chessgroundDests } from 'chessops/compat';
import { ENGINE_PRESETS, type Color, type EngineEval, type EnginePreset, type MoveClass } from '@margin/core/types';
import { attemptAt, searchAttempt } from '@margin/core/classify/judge';
import { fenOf, legalMoveFromUci, positionFromFen } from '@margin/core/chess/position';
import { readLevel } from '@margin/core/level/rating';
import { pieceCount } from '@margin/core/net/tablebase';
import { formatEval } from '@margin/core/maths/winprob';
import { moveLabel } from '@margin/app/lib/format';
import type { Key, Shape } from '../../board';
import { useBoardLook } from '../../data/appearance';
import { ActionBar, BarButton, BoardFrame, FrameHeader, HeaderButton } from '../../design/BoardFrame';
import { Icon } from '../../design/icons';
import { color, font, space } from '../../design/tokens';
import { PlayerStrip, ReviewBoard, type Promotion } from './BoardParts';
import { ClassGlyph } from './ClassGlyph';
import { NoteScroll } from './CoachNote';
import { CLASS_LABEL, withArticle } from './glyphs';
import { moveArrow } from './ideaShapes';
import { clockAt } from './logic';
import { checkPosition } from '../../analysis/engines';
import { probeTablebaseCached } from '../../analysis/manager';
import { useSettings } from '../../data/settings';
import type { ReviewData } from './useReviewData';

type Verdict =
  | { kind: 'idle' }
  | { kind: 'checking'; san: string }
  | { kind: 'result'; san: string; uci: string; cls: MoveClass; evalText: string; correct: boolean }
  | { kind: 'solution' }
  | { kind: 'error'; message: string };

/** "Find a better move" at each of your errors, from the position before it, on the same frame as the review. */
export function RetryMode({
  data,
  plyIndices,
  start,
  orientation,
  onExit,
}: {
  data: ReviewData;
  plyIndices: number[];
  start: number;
  orientation: 'white' | 'black';
  onExit(): void;
}) {
  const look = useBoardLook();
  const [k, setK] = useState(start);
  const [verdict, setVerdict] = useState<Verdict>({ kind: 'idle' });
  const [solved, setSolved] = useState<Set<number>>(new Set());
  const [attempt, setAttempt] = useState<{ fen: string; move: [Key, Key] }>();
  const [promo, setPromo] = useState<Promotion>();
  const plyIndex = plyIndices[k]!;
  const ply = data.plies[plyIndex]!;
  const before = data.evals[plyIndex];
  const best = before?.lines[0];
  const pos = useMemo(() => positionFromFen(ply.fenBefore), [ply.fenBefore]);
  const { game } = data;

  const reset = (next: number) => {
    setK(next);
    setVerdict({ kind: 'idle' });
    setAttempt(undefined);
    setPromo(undefined);
  };

  const judge = async (uci: string) => {
    const tried = attemptAt(data, plyIndex, uci);
    if (!tried || !before) return;
    const { san } = tried;
    setAttempt({ fen: tried.fen, move: [tried.uci.slice(0, 2) as Key, tried.uci.slice(2, 4) as Key] });
    setVerdict({ kind: 'checking', san });
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      // Judged exactly as the review judged the game's moves: same engine options, node budget and rules.
      const { values } = useSettings.getState();
      const preset = (values.enginePreset as EnginePreset) ?? 'fast';
      const exact = data.tablebase?.probes[plyIndex];
      const { verdict: c, after } = await searchAttempt(
        { ...data, evals: data.evals as EngineEval[], moves: data.classify!.moves, level: readLevel(values.level) },
        plyIndex,
        tried,
        (p) => checkPosition(p, { limits: { nodes: p.only ? ENGINE_PRESETS[preset].duel : ENGINE_PRESETS[preset].nodes }, multipv: 3 }),
        { before: exact, after: exact && pieceCount(tried.fen) <= 7 ? await probeTablebaseCached(tried.fen) : undefined },
      );
      if (c.correct) setSolved((s) => new Set(s).add(plyIndex));
      void Haptics.notificationAsync(c.correct ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
      setVerdict({ kind: 'result', san, uci: tried.uci, cls: c.cls, evalText: formatEval(after.lines[0]), correct: c.correct });
    } catch (e) {
      setVerdict({ kind: 'error', message: (e as Error).message });
    }
  };

  const showSolution = () => {
    const u = best?.pvUci[0];
    if (!u) return;
    const m = legalMoveFromUci(pos, u);
    if (!m) return;
    const after = pos.clone();
    after.play(m);
    setAttempt({ fen: fenOf(after), move: [u.slice(0, 2) as Key, u.slice(2, 4) as Key] });
    setVerdict({ kind: 'solution' });
  };

  const tryAgain = () => {
    setAttempt(undefined);
    setVerdict({ kind: 'idle' });
  };

  const turn = pos.turn;
  const canMove = verdict.kind === 'idle' && !attempt && !promo;
  const movable = useMemo(
    () =>
      canMove
        ? {
            color: turn,
            dests: chessgroundDests(pos) as Map<Key, Key[]>,
            onMove: (o: Key, d: Key) => {
              const piece = pos.board.get(o.charCodeAt(0) - 97 + (Number(o[1]) - 1) * 8);
              if (piece?.role === 'pawn' && (d[1] === '8' || d[1] === '1')) setPromo({ from: o, to: d, color: turn });
              else void judge(`${o}${d}`);
            },
          }
        : undefined,
    // judge reads the current position; it changes with `pos`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canMove, pos, turn],
  );

  const shapes: Shape[] = [];
  if (verdict.kind === 'solution' && best?.pvUci[0]) shapes.push(moveArrow(best.pvUci[0]));

  const played = data.classify!.moves[plyIndex]!;
  const bestSan = data.explain?.facts[plyIndex]?.bestSan;
  const done = (verdict.kind === 'result' && verdict.correct) || verdict.kind === 'solution';
  const last = k >= plyIndices.length - 1;
  const wrong = (verdict.kind === 'result' && !verdict.correct) || verdict.kind === 'error';

  const top: Color = orientation === 'white' ? 'b' : 'w';
  const strip = (c: Color) => {
    const p = c === 'w' ? game.white : game.black;
    return <PlayerStrip side={c} name={p.name} rating={p.rating} you={game.myColor === c} clock={clockAt(game, data.plies, c, plyIndex)} />;
  };

  return (
    <BoardFrame
      tabBar={false}
      testID="retry-mode"
      header={
        <FrameHeader
          left={
            <HeaderButton label="Back to review" onPress={onExit} testID="retry-exit">
              <Icon name="back" color={color.text} size={24} />
            </HeaderButton>
          }
          title="Retry mistakes"
        >
          <Text style={s.count}>
            {k + 1} of {plyIndices.length}
            {solved.size ? ` · ${solved.size} solved` : ''}
          </Text>
        </FrameHeader>
      }
      top={strip(top)}
      margin={{ kind: 'rule' }}
      board={(size) => (
        <ReviewBoard
          fen={attempt?.fen ?? ply.fenBefore}
          orientation={orientation}
          lastMove={attempt?.move}
          shapes={shapes}
          movable={movable}
          theme={look.theme}
          pieceSet={look.pieceSet}
          size={size}
          glyph={verdict.kind === 'result' && attempt ? { square: attempt.move[1], cls: verdict.cls, id: `${k}-${verdict.uci}` } : undefined}
          exploring={false}
          promo={promo}
          onPromote={(r) => {
            setPromo(undefined);
            if (promo) void judge(`${promo.from}${promo.to}${r}`);
          }}
          onPromoCancel={() => setPromo(undefined)}
        />
      )}
      bottom={strip(top === 'w' ? 'b' : 'w')}
      dock={
        <View style={s.dock}>
          <NoteScroll key={k} follow={verdict.kind}>
            <View style={s.head}>
              <ClassGlyph cls={played.cls} size={20} />
              <Text style={s.headline} numberOfLines={1}>
                Find a better move than {moveLabel(ply.moveNumber, ply.color)} {ply.san}
              </Text>
            </View>
            <Text style={s.sentence}>
              {turn === 'white' ? 'White' : 'Black'} to move. In the game {ply.san} was {withArticle(played.cls)}. Play the move you would choose instead.
            </Text>
            <RetryVerdict verdict={verdict} bestSan={bestSan} bestEval={formatEval(best)} />
          </NoteScroll>
        </View>
      }
      actions={
        <ActionBar>
          <BarButton label="Previous position" icon="prev" onPress={() => reset(k - 1)} disabled={k === 0} testID="retry-prev" />
          {done ? (
            last ? (
              <BarButton label="Back to review" kind="primary" grow onPress={onExit} testID="retry-done" />
            ) : (
              <BarButton label="Next position" kind="primary" grow onPress={() => reset(k + 1)} testID="retry-next-primary" />
            )
          ) : wrong ? (
            <BarButton label="Try again" kind="primary" grow onPress={tryAgain} testID="retry-again" />
          ) : (
            <BarButton label="Show the answer" grow onPress={showSolution} disabled={verdict.kind === 'checking'} testID="retry-answer" />
          )}
          <BarButton label="Next position" icon="next" onPress={() => reset(k + 1)} disabled={last} testID="retry-next" />
        </ActionBar>
      }
    />
  );
}

function RetryVerdict({ verdict, bestSan, bestEval }: { verdict: Verdict; bestSan?: string; bestEval: string }) {
  switch (verdict.kind) {
    case 'idle':
      return null;
    case 'checking':
      return <Text style={s.quiet}>Checking {verdict.san} with the engine</Text>;
    case 'error':
      return <Text style={s.error}>{verdict.message}</Text>;
    case 'solution':
      return (
        <Text style={[s.text, s.answer]}>
          The engine’s choice is <Text style={s.mono}>{bestSan ?? 'shown on the board'}</Text> ({bestEval}).
        </Text>
      );
    case 'result':
      return (
        <View style={s.verdict}>
          <View style={s.verdictGlyph}>
            <ClassGlyph cls={verdict.cls} size={16} />
          </View>
          <Text style={[s.text, s.flex]}>
            {verdict.correct ? 'Correct. ' : 'Not quite. '}
            <Text style={s.mono}>{verdict.san}</Text> rates {CLASS_LABEL[verdict.cls].toLowerCase()} ({verdict.evalText}).
          </Text>
        </View>
      );
  }
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  dock: { flex: 1, paddingHorizontal: space(4), paddingTop: space(3) },
  count: { paddingRight: space(3), fontFamily: font.mono, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space(2), height: 24 },
  headline: { flexShrink: 1, fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  sentence: { marginTop: space(2), fontFamily: font.serif, fontSize: 19, lineHeight: 26, color: color.text },
  text: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text },
  quiet: { marginTop: space(3), fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
  error: { marginTop: space(3), fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.accentInk },
  answer: { marginTop: space(3) },
  mono: { fontFamily: font.mono },
  verdict: { flexDirection: 'row', alignItems: 'flex-start', gap: space(2), marginTop: space(3) },
  verdictGlyph: { marginTop: 3 },
});
