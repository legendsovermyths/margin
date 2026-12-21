import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { chessgroundDests } from 'chessops/compat';
import { makeSan } from 'chessops/san';
import { ENGINE_PRESETS, type EnginePreset, type MoveClass } from '@margin/core/types';
import { classifyMove } from '@margin/core/classify/classify';
import { fenKey, fenOf, legalMoveFromUci, positionFromFen, standardUci } from '@margin/core/chess/position';
import { formatEval } from '@margin/core/maths/winprob';
import { moveLabel } from '@margin/app/lib/format';
import type { Key, Shape } from '../../board';
import { useBoardLook } from '../../data/appearance';
import { Button } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { ReviewBoard, STRIP_H } from './BoardParts';
import { ClassGlyph } from './ClassGlyph';
import { CLASS_LABEL, withArticle } from './glyphs';
import { moveArrow } from './ideaShapes';
import { checkPosition } from '../../analysis/engines';
import { useSettings } from '../../data/settings';
import type { ReviewData } from './useReviewData';

type Verdict =
  | { kind: 'idle' }
  | { kind: 'checking'; san: string }
  | { kind: 'result'; san: string; uci: string; cls: MoveClass; evalText: string; correct: boolean }
  | { kind: 'solution' }
  | { kind: 'error'; message: string };

/** A retry attempt is right when the review's classifier rates it Excellent or better. */
const GOOD: ReadonlySet<MoveClass> = new Set(['brilliant', 'great', 'best', 'excellent']);

/** "Find the better move" at each of your errors, from the position before it. */
export function RetryMode({
  data,
  plyIndices,
  start,
  orientation,
  size,
  wide,
  stripH = STRIP_H,
  bottomInset = 0,
  onExit,
}: {
  data: ReviewData;
  plyIndices: number[];
  start: number;
  orientation: 'white' | 'black';
  size: number;
  wide: boolean;
  /** Height of the strip over the board, as in the review. */
  stripH?: number;
  bottomInset?: number;
  onExit(): void;
}) {
  const look = useBoardLook();
  const [k, setK] = useState(start);
  const [verdict, setVerdict] = useState<Verdict>({ kind: 'idle' });
  const [solved, setSolved] = useState<Set<number>>(new Set());
  const [attempt, setAttempt] = useState<{ fen: string; move: [Key, Key] }>();
  const plyIndex = plyIndices[k]!;
  const ply = data.plies[plyIndex]!;
  const before = data.evals[plyIndex];
  const best = before?.lines[0];
  const pos = useMemo(() => positionFromFen(ply.fenBefore), [ply.fenBefore]);

  const reset = (next: number) => {
    setK(next);
    setVerdict({ kind: 'idle' });
    setAttempt(undefined);
  };

  const judge = async (uci: string) => {
    const move = legalMoveFromUci(pos, uci);
    if (!move || !before) return;
    const san = makeSan(pos, move);
    const after = pos.clone();
    after.play(move);
    const fenAfter = fenOf(after);
    const std = standardUci(pos, move);
    setAttempt({ fen: fenAfter, move: [std.slice(0, 2) as Key, std.slice(2, 4) as Key] });
    setVerdict({ kind: 'checking', san });
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      // Judged exactly as the review judged the game's moves: same engine options and node budget.
      const preset = (useSettings.getState().values.enginePreset as EnginePreset) ?? 'fast';
      const afterEval = await checkPosition(fenAfter, fenKey(fenAfter), { limits: { nodes: ENGINE_PRESETS[preset].nodes }, multipv: 3 });
      const c = classifyMove({
        color: ply.color,
        uci: std,
        fenBefore: ply.fenBefore,
        legalMoveCount: ply.legalMoveCount,
        inBook: false,
        isPromotion: !!move.promotion,
        before,
        after: afterEval,
      });
      const correct = GOOD.has(c.cls);
      if (correct) setSolved((s) => new Set(s).add(plyIndex));
      void Haptics.notificationAsync(correct ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
      setVerdict({ kind: 'result', san, uci: std, cls: c.cls, evalText: formatEval(afterEval.lines[0]), correct });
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
  const canMove = verdict.kind === 'idle' && !attempt;
  const movable = useMemo(
    () =>
      canMove
        ? {
            color: turn,
            dests: chessgroundDests(pos) as Map<Key, Key[]>,
            onMove: (o: Key, d: Key) => {
              const piece = pos.board.get(o.charCodeAt(0) - 97 + (Number(o[1]) - 1) * 8);
              const promo = piece?.role === 'pawn' && (d[1] === '8' || d[1] === '1') ? 'q' : '';
              void judge(`${o}${d}${promo}`);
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
  const verdictDone = (verdict.kind === 'result' && verdict.correct) || verdict.kind === 'solution';

  const board = (
    <View>
      <View style={[s.strip, { height: stripH }]}>
        <Text style={s.stripText}>
          {turn === 'white' ? 'White' : 'Black'} to move · {moveLabel(ply.moveNumber, ply.color)}
        </Text>
      </View>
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
        onPromote={() => undefined}
        onPromoCancel={() => undefined}
      />
    </View>
  );

  // Short phones get shorter buttons, so the panel fits under the board without scrolling.
  const b = { height: stripH < STRIP_H ? 36 : 44 };
  const panel = (
    <View style={[s.panel, { paddingBottom: Math.max(space(3), bottomInset - space(2)) }]}>
      <View style={s.head}>
        <View style={s.flex}>
          <Text style={s.title}>Find the better move</Text>
          <Text style={s.meta}>
            Position {k + 1} of {plyIndices.length} · {solved.size} solved
          </Text>
        </View>
        <Button label="Back to review" variant="quiet" onPress={onExit} style={b} testID="retry-exit" />
      </View>
      <View style={s.game}>
        <ClassGlyph cls={played.cls} size={18} />
        <Text style={s.gameLabel}>In the game</Text>
        <Text style={s.gameMove}>
          {moveLabel(ply.moveNumber, ply.color)} {ply.san}
        </Text>
      </View>
      <Text style={s.text}>
        {ply.san} was {withArticle(played.cls)}. Play the move you would choose instead.
      </Text>
      <RetryVerdict verdict={verdict} bestSan={bestSan} bestEval={formatEval(best)} />
      <View style={s.actions}>
        {(verdict.kind === 'result' && !verdict.correct) || verdict.kind === 'error' ? <Button label="Try again" onPress={tryAgain} style={b} /> : null}
        {!verdictDone && verdict.kind !== 'checking' && <Button label="Show the answer" variant="quiet" onPress={showSolution} style={b} />}
      </View>
      <View style={s.flex} />
      <View style={s.nav}>
        <Button label="Previous" variant="quiet" disabled={k === 0} onPress={() => reset(k - 1)} style={b} />
        <Button label="Next position" variant={verdictDone ? 'primary' : 'plain'} disabled={k >= plyIndices.length - 1} onPress={() => reset(k + 1)} style={b} />
      </View>
    </View>
  );

  if (wide)
    return (
      <View style={s.wide}>
        {board}
        {panel}
      </View>
    );
  return (
    <View style={s.flex}>
      <View style={s.center}>{board}</View>
      {panel}
    </View>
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
        <Text style={s.text}>
          The engine’s choice is <Text style={s.mono}>{bestSan ?? 'shown on the board'}</Text> ({bestEval}).
        </Text>
      );
    case 'result':
      return (
        <View style={s.verdict}>
          <ClassGlyph cls={verdict.cls} size={16} />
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
  center: { alignItems: 'center' },
  wide: { flex: 1, flexDirection: 'row', gap: space(6), paddingHorizontal: space(4) },
  strip: { justifyContent: 'center', paddingHorizontal: space(3) },
  stripText: { fontFamily: font.sans, fontSize: 14, color: color.text2 },
  panel: { flex: 1, gap: space(2), paddingHorizontal: space(4), paddingTop: space(3) },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space(2) },
  title: { fontFamily: font.serifMedium, fontSize: 20, lineHeight: 26, color: color.text },
  meta: { fontFamily: font.mono, fontSize: 12, color: color.text3, fontVariant: ['tabular-nums'], marginTop: 2 },
  game: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  gameLabel: { fontFamily: font.sansMedium, fontSize: 14, color: color.text },
  gameMove: { fontFamily: font.mono, fontSize: 13, color: color.text3 },
  text: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text },
  quiet: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
  error: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.accentInk },
  mono: { fontFamily: font.mono },
  verdict: { flexDirection: 'row', alignItems: 'flex-start', gap: space(2), paddingTop: 3 },
  actions: { flexDirection: 'row', gap: space(2), flexWrap: 'wrap' },
  nav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: space(2),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.rule,
  },
});
