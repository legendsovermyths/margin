import { useEffect, useMemo, useRef, useState } from 'react';
import { playSound } from '../../lib/sound';
import { moveSound } from '@margin/app/lib/moveSound';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { chessgroundDests } from 'chessops/compat';
import { ENGINE_PRESETS, type Color, type EngineEval, type EnginePreset, type MoveClass } from '@margin/core/types';
import { attemptAt, searchAttempt } from '@margin/core/classify/judge';
import { fenOf, legalMoveFromUci, positionFromFen } from '@margin/core/chess/position';
import { composeBubble } from '@margin/core/explain/bubble';
import type { Takeaway } from '@margin/core/guide/guide';
import { BECAUSE, type Because } from '@margin/core/trainer/puzzles';
import type { MomentResult } from '@margin/app/review/moment';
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
import { clockAt, noBreak, perspectiveOf } from './logic';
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

/** The guided review: the same board and judge as Retry, a few chosen moments, and one thing to take away. */
export interface Guide {
  /** They are finer points, not mistakes. */
  finer: boolean;
  /** Play a move before the answer is shown. */
  tryFirst: boolean;
  takeaway?: Takeaway;
  /** Mistakes the guided moments left out. */
  rest: number;
  /** Saves how a moment went; resolves to whether the position will come back in Puzzles. */
  onMoment(ply: number, r: MomentResult): Promise<boolean>;
}

/** "Find a better move" at each of your errors, from the position before it, on the same frame as the review. */
export function RetryMode({
  data,
  plyIndices,
  start,
  orientation,
  guide,
  onExit,
}: {
  data: ReviewData;
  plyIndices: number[];
  start: number;
  orientation: 'white' | 'black';
  guide?: Guide;
  onExit(): void;
}) {
  const look = useBoardLook();
  const [k, setK] = useState(start);
  const first: Verdict = guide && !guide.tryFirst ? { kind: 'solution' } : { kind: 'idle' };
  const [verdict, setVerdict] = useState<Verdict>(first);
  const [because, setBecause] = useState<Because>();
  const [finished, setFinished] = useState(false);
  const [coming, setComing] = useState(0);
  const [solved, setSolved] = useState<Set<number>>(new Set());
  const [attempt, setAttempt] = useState<{ fen: string; move: [Key, Key] }>();
  const [promo, setPromo] = useState<Promotion>();
  const plyIndex = plyIndices[k]!;
  const ply = data.plies[plyIndex]!;
  const before = data.evals[plyIndex];
  const best = before?.lines[0];
  const pos = useMemo(() => positionFromFen(ply.fenBefore), [ply.fenBefore]);
  const { game } = data;

  // How this moment went, saved once, however often it's visited. A wrong try means it wasn't found.
  const moment = useRef({ startedAt: Date.now(), missed: false });
  const saved = useRef(new Set<number>());
  const done = (verdict.kind === 'result' && verdict.correct) || verdict.kind === 'solution';
  const leave = async () => {
    const m = moment.current;
    if (!guide || !(done || m.missed) || saved.current.has(plyIndex)) return;
    saved.current.add(plyIndex);
    const r: MomentResult = { solved: verdict.kind === 'result' && verdict.correct && !m.missed, timeMs: Date.now() - m.startedAt, ...(because ? { because } : {}) };
    if (await guide.onMoment(plyIndex, r)) setComing((n) => n + 1);
  };
  // Leaving the screen any other way (a link, a swipe back) counts too, once there was time to look.
  const leaving = useRef(leave);
  leaving.current = leave;
  useEffect(() => {
    const at = moment;
    return () => {
      if (Date.now() - at.current.startedAt > 1000) void leaving.current();
    };
  }, []);

  const reset = async (next: number) => {
    await leave();
    moment.current = { startedAt: Date.now(), missed: false };
    setK(next);
    // One that was already answered shows its answer again.
    setVerdict(guide && saved.current.has(plyIndices[next]!) ? { kind: 'solution' } : first);
    setBecause(undefined);
    setAttempt(undefined);
    setPromo(undefined);
  };
  const exit = async () => {
    await leave();
    onExit();
  };
  const finish = async () => {
    await leave();
    setFinished(true);
  };

  const judge = async (uci: string) => {
    const tried = attemptAt(data, plyIndex, uci);
    if (!tried || !before) return;
    const { san } = tried;
    setAttempt({ fen: tried.fen, move: [tried.uci.slice(0, 2) as Key, tried.uci.slice(2, 4) as Key] });
    setVerdict({ kind: 'checking', san });
    const mine = moment.current;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void playSound(moveSound(san));
    try {
      // Judged exactly as the review judged the game's moves: same engine options, node budget and rules.
      const { values } = useSettings.getState();
      const preset = (values.enginePreset as EnginePreset) ?? 'fast';
      const exact = data.tablebase?.probes[plyIndex];
      const { verdict: c, after } = await searchAttempt(
        { ...data, evals: data.evals as EngineEval[], moves: data.classify!.moves, level: readLevel(values.level) },
        plyIndex,
        tried,
        (p) => checkPosition(p, { limits: { nodes: p.only ? ENGINE_PRESETS[preset].duel : ENGINE_PRESETS[preset].nodes }, multipv: 3, exact: true }),
        { before: exact, after: exact && pieceCount(tried.fen) <= 7 ? await probeTablebaseCached(tried.fen) : undefined },
      );
      // Moved on while it was being checked: the result belongs to a position that's gone.
      if (moment.current !== mine) return;
      if (!c.correct) mine.missed = true;
      else if (!guide || !mine.missed) setSolved((s) => new Set(s).add(plyIndex));
      void Haptics.notificationAsync(c.correct ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
      setVerdict({ kind: 'result', san, uci: tried.uci, cls: c.cls, evalText: formatEval(after.lines[0]), correct: c.correct });
    } catch (e) {
      if (moment.current !== mine) return;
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
    void playSound('move');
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
  const facts = data.explain?.facts[plyIndex];
  const bestSan = facts?.bestSan;
  const bubble = useMemo(() => facts && composeBubble(facts, { perspective: perspectiveOf(game.myColor, ply.color) }), [facts, game.myColor, ply.color]);
  const last = k >= plyIndices.length - 1;
  const wrong = (verdict.kind === 'result' && !verdict.correct) || verdict.kind === 'error';

  const top: Color = orientation === 'white' ? 'b' : 'w';
  const strip = (c: Color) => {
    const p = c === 'w' ? game.white : game.black;
    return <PlayerStrip side={c} name={p.name} rating={p.rating} you={game.myColor === c} clock={clockAt(game, data.plies, c, plyIndex)} />;
  };

  if (finished && guide) return <Finish data={data} guide={guide} plies={plyIndices} found={solved.size} coming={coming} onExit={onExit} />;

  return (
    <BoardFrame
      tabBar={false}
      testID="retry-mode"
      header={
        <FrameHeader
          left={
            <HeaderButton label="Back to review" onPress={() => void exit()} testID="retry-exit">
              <Icon name="back" color={color.text} size={24} />
            </HeaderButton>
          }
          title={!guide ? 'Retry mistakes' : guide.finer ? 'Finer points' : 'Key moments'}
        >
          <Text style={s.count}>
            {k + 1} of {plyIndices.length}
            {solved.size ? ` · ${solved.size} ${guide ? 'found' : 'solved'}` : ''}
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
          {/* The explanation takes the question's place, so it's read from the top. */}
          <NoteScroll key={`${k}${done ? '-done' : ''}`} follow={verdict.kind}>
            {!done && (
              <>
                <View style={s.head}>
                  {!guide?.finer && <ClassGlyph cls={played.cls} size={20} />}
                  <Text style={s.headline} numberOfLines={1}>
                    Find a better move than {moveLabel(ply.moveNumber, ply.color)} {ply.san}
                  </Text>
                </View>
                <Text style={s.sentence}>
                  {turn === 'white' ? 'White' : 'Black'} to move. {guide?.finer ? `${ply.san} was fine for your level, and there was something better.` : `In the game ${ply.san} was ${withArticle(played.cls)}.`} Play the move you would
                  choose instead.
                </Text>
              </>
            )}
            <RetryVerdict verdict={verdict} bestSan={bestSan} bestEval={formatEval(best)} />
            {done && bubble && (
              <View style={s.why}>
                <View style={s.head}>
                  {!guide?.finer && <ClassGlyph cls={played.cls} size={20} />}
                  <Text style={s.headline}>{bubble.headline}</Text>
                </View>
                <Text style={s.sentence}>{noBreak(bubble.sentence)}</Text>
                {bubble.note && <Text style={s.note}>{noBreak(bubble.note)}</Text>}
                {bubble.tip && (
                  <Text style={s.note}>
                    <Text style={s.tipLead}>Next time:</Text> {bubble.tip.charAt(0).toLowerCase() + bubble.tip.slice(1)}
                  </Text>
                )}
              </View>
            )}
            {guide && done && ply.color === game.myColor && (
              <View style={s.because} accessibilityRole="radiogroup" accessibilityLabel="What happened here? Optional.">
                <Text style={s.becauseAsk}>What happened here?</Text>
                <View style={s.chips}>
                  {BECAUSE.map((b) => {
                    const on = because === b.id;
                    return (
                      <Pressable
                        key={b.id}
                        onPress={() => setBecause(on ? undefined : b.id)}
                        hitSlop={4}
                        style={({ pressed }) => [s.chip, on && s.chipOn, pressed && s.pressed]}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on }}
                        testID={`because-${b.id}`}
                      >
                        <Text style={[s.chipText, on && s.chipTextOn]}>{b.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}
          </NoteScroll>
        </View>
      }
      actions={
        <ActionBar>
          <BarButton label="Previous position" icon="prev" onPress={() => void reset(k - 1)} disabled={k === 0} testID="retry-prev" />
          {done ? (
            last ? (
              <BarButton label={guide ? 'Finish' : 'Back to review'} kind="primary" grow onPress={() => void (guide ? finish() : exit())} testID="retry-done" />
            ) : (
              <BarButton label={guide ? 'Next moment' : 'Next position'} kind="primary" grow onPress={() => void reset(k + 1)} testID="retry-next-primary" />
            )
          ) : wrong ? (
            <BarButton label="Try again" kind="primary" grow onPress={tryAgain} testID="retry-again" />
          ) : (
            <BarButton label={guide ? 'Just show me' : 'Show the answer'} grow onPress={showSolution} disabled={verdict.kind === 'checking'} testID="retry-answer" />
          )}
          <BarButton label={guide ? 'Next moment' : 'Next position'} icon="next" onPress={() => void reset(k + 1)} disabled={last} testID="retry-next" />
        </ActionBar>
      }
    />
  );
}

/** What the guided review leaves you with: one habit, and what happens to the positions. */
function Finish({ data, guide, plies, found, coming, onExit }: { data: ReviewData; guide: Guide; plies: number[]; found: number; coming: number; onExit(): void }) {
  const insets = useSafeAreaInsets();
  const t = guide.takeaway;
  const moves = [...new Set(t?.plies.map((i) => data.plies[i]!.moveNumber) ?? [])];
  return (
    <View style={[s.end, { paddingTop: insets.top + space(12), paddingBottom: Math.max(insets.bottom, space(4)) }]} testID="guide-end">
      <View style={s.endText}>
        <Text style={s.quiet}>{guide.tryFirst ? `You found ${found} of ${plies.length}` : `${plies.length} ${plies.length === 1 ? 'moment' : 'moments'}`}</Text>
        <Text style={s.endTip} accessibilityRole="header">
          {t ? t.tip : guide.finer ? 'A clean game for your level. These points are the next step up.' : 'That’s the whole of it.'}
        </Text>
        {t && (
          <Text style={s.endLine}>
            {moves.length === 1 ? `It would have helped on move ${moves[0]}.` : `It would have helped on moves ${moves.slice(0, -1).join(', ')} and ${moves.at(-1)}.`}
            {t.history ? ` ${t.history}` : ''}
          </Text>
        )}
        {coming > 0 && <Text style={s.endLine}>{coming === 1 ? 'One position comes' : `${coming} positions come`} back tomorrow in Puzzles, with your missed ones.</Text>}
        {guide.rest > 0 && <Text style={s.endLine}>{guide.rest === 1 ? 'One more mistake is' : `${guide.rest} more mistakes are`} marked in the move list.</Text>}
      </View>
      <View style={s.endAction}>
        <BarButton label="Back to the game" kind="primary" grow onPress={onExit} testID="guide-done" />
      </View>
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
  why: { marginTop: space(4) },
  note: { marginTop: space(1), fontFamily: font.sans, fontSize: 15, lineHeight: 21, color: color.text2 },
  tipLead: { fontFamily: font.sansMedium, color: color.text },
  because: { marginTop: space(4), paddingTop: space(3), borderTopWidth: 1, borderTopColor: color.rule },
  becauseAsk: { fontFamily: font.sans, fontSize: 14, color: color.text2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: space(2) },
  chip: { height: 36, justifyContent: 'center', paddingHorizontal: space(2), borderRadius: 6, borderWidth: 1, borderColor: color.ruleStrong },
  chipOn: { backgroundColor: color.text, borderColor: color.text },
  chipText: { fontFamily: font.sansMedium, fontSize: 13, color: color.text },
  chipTextOn: { color: color.bg },
  pressed: { opacity: 0.6 },
  end: { flex: 1, paddingHorizontal: space(5), backgroundColor: color.bg },
  endText: { flex: 1 },
  endTip: { marginTop: space(4), fontFamily: font.serifMedium, fontSize: 30, lineHeight: 38, color: color.text },
  endLine: { marginTop: space(4), fontFamily: font.sans, fontSize: 16, lineHeight: 24, color: color.text2 },
  endAction: { flexDirection: 'row' },
  verdict: { flexDirection: 'row', alignItems: 'flex-start', gap: space(2), marginTop: space(3) },
  verdictGlyph: { marginTop: 3 },
});
