import { useMemo } from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import type { EngineLine } from '@margin/core/types';
import type { LiveEvent } from '@margin/core/engine/types';
import { composeBubble } from '@margin/core/explain/bubble';
import { formatEval } from '@margin/core/maths/winprob';
import { isError } from '@margin/core/classify/classify';
import { variationLabels, type Variation } from '@margin/core/analysis/variation';
import { formatSpent, moveLabel } from '@margin/app/lib/format';
import { Button } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { ClassGlyph } from './ClassGlyph';
import { CLASS_COLOR, CLASS_LABEL } from './glyphs';
import { exploreFact, noBreak, numberedLine, perspectiveOf } from './logic';
import type { ReviewData } from './useReviewData';

export interface Status {
  text: string;
  /** 0..1 when the review is running. */
  fraction?: number;
  action?: { label: string; onPress(): void };
}

/** Where the review stands, with a hairline of progress while it runs. */
export function StatusLine({ status }: { status: Status }) {
  return (
    <View style={s.status}>
      <View style={s.statusRow}>
        <Text style={s.statusText} numberOfLines={2}>
          {status.text}
        </Text>
        {status.action && <Button label={status.action.label} variant="quiet" onPress={status.action.onPress} />}
      </View>
      {status.fraction !== undefined && (
        <View style={s.progress}>
          <View style={[s.progressFill, { width: `${Math.round(Math.max(0, Math.min(1, status.fraction)) * 100)}%` }]} />
        </View>
      )}
    </View>
  );
}

/** The current move: its class in colour, the bubble sentence from its facts, the explanation for errors and the engine lines before it. */
export function MovePanel({
  data,
  cursor,
  onNextKey,
  onRetry,
}: {
  data: ReviewData;
  cursor: number;
  onNextKey?: () => void;
  onRetry?: () => void;
}) {
  const i = cursor - 1;
  const ply = cursor > 0 ? data.plies[i] : undefined;
  const cls = ply ? data.classify?.moves[i] : undefined;
  const facts = ply ? data.explain?.facts[i] : undefined;
  const template = ply ? data.explain?.text[i] : undefined;
  const before = ply ? data.evals[i] : data.evals[0];
  const fenBefore = ply ? ply.fenBefore : data.game.initialFen;
  const bubble = useMemo(() => {
    if (!ply || !facts) return undefined;
    return composeBubble(facts, { perspective: perspectiveOf(data.game.myColor, ply.color), lastBook: data.opening?.lastBookPly === i });
  }, [ply, facts, data.game.myColor, data.opening?.lastBookPly, i]);
  const err = !!cls && isError(cls.cls);

  const actions = (onNextKey || onRetry) && (
    <View style={s.actions}>
      {onRetry && <Button label="Retry" variant="plain" onPress={onRetry} style={s.action} />}
      {onNextKey && <Button label="Next key moment" variant="plain" onPress={onNextKey} style={s.action} testID="next-key" />}
    </View>
  );

  return (
    <View style={s.panel}>
      {ply ? (
        <View style={s.body}>
          <View style={s.head}>
            {cls && <ClassGlyph cls={cls.cls} size={18} />}
            {cls && <Text style={[s.cls, { color: CLASS_COLOR[cls.cls] }]}>{CLASS_LABEL[cls.cls]}</Text>}
            <Text style={s.moveName}>
              {moveLabel(ply.moveNumber, ply.color)} {ply.san}
            </Text>
            <View style={s.flex} />
            {bubble && <Text style={s.eval}>{bubble.evalText}</Text>}
          </View>
          {bubble ? (
            <Text style={s.sentence} selectable>
              {noBreak(bubble.sentence)}
            </Text>
          ) : (
            <Text style={s.quiet}>{data.analysing ? 'Waiting for the engine' : 'Not reviewed yet'}</Text>
          )}
          {err && template && (
            <Text style={s.detail} selectable>
              {noBreak(template)}
            </Text>
          )}
          {ply.timeSpentMs !== undefined && <Text style={s.meta}>Time spent {formatSpent(ply.timeSpentMs)}</Text>}
          {actions}
        </View>
      ) : (
        data.game.analysedAt && (
          <View style={s.body}>
            <Text style={s.startHead}>{data.opening?.opening?.name ?? 'Start position'}</Text>
            <Text style={s.sentenceSmall}>Let’s go through the game. Next key moment takes you from one to the next.</Text>
            {actions}
          </View>
        )
      )}

      {before && before.lines.length > 0 && !before.terminal && (
        <View style={s.lines}>
          <Text style={s.linesTitle}>{ply ? `Engine lines before ${moveLabel(ply.moveNumber, ply.color)} ${ply.san}` : 'Engine lines'}</Text>
          {before.lines.slice(0, 3).map((l) => (
            <EngineRow key={l.rank} line={l} fen={fenBefore} played={!!ply && l.pvUci[0] === ply.uci} />
          ))}
        </View>
      )}
    </View>
  );
}

function EngineRow({ line, fen, played }: { line: EngineLine; fen: string; played?: boolean }) {
  return (
    <View style={s.line}>
      <Text style={s.lineEval}>{formatEval(line)}</Text>
      <Text style={[s.lineMoves, played && s.linePlayed]} numberOfLines={1}>
        {numberedLine(fen, line.pvUci, 9)}
      </Text>
    </View>
  );
}

/** The panel while the user tries a line that wasn't played: engine facts only, no grades. */
export function ExplorePanel({
  variation,
  fen,
  live,
  error,
  before,
  onGoto,
}: {
  variation: Variation;
  fen: string;
  live?: LiveEvent;
  error?: string;
  before?: EngineLine;
  onGoto(n: number): void;
}) {
  const labels = variationLabels(variation);
  const mv = variation.moves[variation.at - 1]!;
  const after = live?.lines[0];
  const terminal = mv.mate ? 'checkmate' : live?.terminal;
  return (
    <View style={[s.panel, s.body]}>
      <View style={s.xpLine}>
        {variation.moves.map((m, k) => (
          <Pressable key={k} onPress={() => onGoto(k + 1)} hitSlop={4} style={[s.xpMove, k + 1 === variation.at && s.xpMoveOn]} accessibilityRole="button">
            <Text style={[s.xpSan, k + 1 === variation.at && s.sanOn]}>
              {labels[k] ? <Text style={s.xpNum}>{labels[k]} </Text> : null}
              {m.san}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.fact}>{exploreFact(mv, before, live, terminal)}</Text>
      <View style={s.lines}>
        <Text style={s.linesTitle}>{terminal ? 'Engine' : `Best line${live ? ` · depth ${live.depth}` : ''}`}</Text>
        {terminal ? (
          <Text style={s.quiet}>{terminal === 'checkmate' ? 'Checkmate' : terminal === 'stalemate' ? 'Stalemate' : 'Draw by insufficient material'}</Text>
        ) : after ? (
          <EngineRow line={after} fen={fen} />
        ) : (
          <Text style={s.quiet}>{error ? 'Stockfish is not ready' : 'Thinking'}</Text>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  panel: { gap: space(4) },
  body: { gap: space(2) },
  flex: { flex: 1 },
  status: { gap: space(2) },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 32 },
  statusText: { flex: 1, fontFamily: font.sans, fontSize: 14, color: color.text2, fontVariant: ['tabular-nums'] },
  progress: { height: 2, backgroundColor: color.rule },
  progressFill: { height: 2, backgroundColor: color.text2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 24 },
  cls: { fontFamily: font.sansSemi, fontSize: 14 },
  moveName: { fontFamily: font.mono, fontSize: 13, color: color.text3 },
  eval: { fontFamily: font.mono, fontSize: 13, color: color.text2, fontVariant: ['tabular-nums'] },
  sentence: { fontFamily: font.serif, fontSize: 19, lineHeight: 26, color: color.text },
  sentenceSmall: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
  startHead: { fontFamily: font.serifMedium, fontSize: 20, lineHeight: 26, color: color.text },
  detail: { fontFamily: font.sans, fontSize: 14, lineHeight: 21, color: color.text2 },
  meta: { fontFamily: font.mono, fontSize: 12, color: color.text3, fontVariant: ['tabular-nums'] },
  quiet: { fontFamily: font.sans, fontSize: 14, color: color.text3 },
  actions: { flexDirection: 'row', gap: space(2), marginTop: space(1) },
  action: { height: 36 },
  lines: { gap: space(1), paddingTop: space(3), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule },
  linesTitle: { fontFamily: font.sans, fontSize: 12, color: color.text3, marginBottom: space(1) },
  line: { flexDirection: 'row', alignItems: 'center', gap: space(2), height: 22 },
  lineEval: {
    width: 52,
    textAlign: 'right',
    paddingRight: space(2),
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: color.rule,
    fontFamily: font.mono,
    fontSize: 12,
    color: color.text,
    fontVariant: ['tabular-nums'],
  },
  lineMoves: { flex: 1, fontFamily: font.mono, fontSize: 12, color: color.text2 },
  linePlayed: { color: color.text },
  xpLine: { flexDirection: 'row', flexWrap: 'wrap', gap: space(1) },
  xpMove: { height: 28, justifyContent: 'center', paddingHorizontal: space(1), borderBottomWidth: 2, borderBottomColor: 'transparent' },
  xpMoveOn: { borderBottomColor: color.accent },
  xpSan: { fontFamily: font.mono, fontSize: 14, color: color.text2 },
  sanOn: { color: color.text },
  xpNum: { color: color.text3, fontSize: 12 },
  fact: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text },
});
