import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ComparisonState, Explanation } from '@margin/app/analysis/explain';
import { comparedLine, keepCompared, showCompared, startCompare, type LineStart, type Shown } from '@margin/app/analysis/shown';
import { isError } from '@margin/core/classify/classify';
import { sanOfUci } from '@margin/core/chess/position';
import { formatEval } from '@margin/core/maths/winprob';
import type { EngineLine } from '@margin/core/types';
import { Icon } from '../../design/icons';
import { color, font, space } from '../../design/tokens';
import { ClassGlyph } from '../review/ClassGlyph';
import { NoteScroll } from '../review/CoachNote';
import { CLASS_LABEL } from '../review/glyphs';
import { noBreak } from '../review/logic';
import { LineMoves } from './LineMoves';
import { terminalText } from './panels';
import { MAX_COMPARED, useCompare, usePreview, type CompareSet } from './store';

// What goes under the board in place of the moves: why a move works, and moves side by side.

function Link({ label, onPress, testID }: { label: string; onPress(): void; testID?: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" testID={testID} style={({ pressed }) => [s.link, pressed && s.pressed]}>
      <Text style={s.linkText}>{label}</Text>
    </Pressable>
  );
}

function EvalLine({ line, fen, from }: { line: EngineLine; fen: string; from: LineStart }) {
  return (
    <View style={s.evalLine}>
      <Text style={s.lineEval}>{formatEval(line)}</Text>
      <LineMoves fen={fen} pv={line.pvUci} {...from} />
    </View>
  );
}

function Lines({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={s.lines}>
      <Text style={s.label}>{title}</Text>
      {children}
    </View>
  );
}

/** What the move on the board does, what was better, and how play goes on. */
export function ExplainNote({ shown, explanation }: { shown: Shown; explanation: Explanation }) {
  const ready = explanation.status === 'ready' ? explanation : undefined;
  const move = ready?.move;
  const cls = move?.classification;
  const better = move && cls && !cls.isTopMove && cls.cls !== 'forced' ? move.before.lines[0] : undefined;
  const over = ready?.position.terminal;
  return (
    <View style={s.dock} testID="understand">
      <NoteScroll>
        {shown.title && (
          <View style={s.head}>
            {cls && <ClassGlyph cls={cls.cls} size={20} />}
            <Text style={s.title} numberOfLines={1}>
              {shown.title}
              {cls ? <Text style={s.grade}> {CLASS_LABEL[cls.cls]}</Text> : null}
            </Text>
            <View style={s.flex} />
            {move && cls?.cls !== 'forced' && <Link label="Compare" onPress={() => startCompare(move, shown)} testID="compare" />}
            {ready && !over && <Text style={s.eval}>{formatEval(ready.position.lines[0])}</Text>}
          </View>
        )}
        {explanation.status === 'failed' ? (
          <Text style={s.quiet}>This move could not be analysed</Text>
        ) : !shown.title ? (
          <Text style={s.quiet}>Play a move on the board to see what it does, or tap one below.</Text>
        ) : move ? (
          <Text style={s.sentence} testID="explanation">
            {noBreak(move.text)}
          </Text>
        ) : (
          <Text style={s.quiet}>Working it out</Text>
        )}
        {better && move && cls && (
          <Lines title={isError(cls.cls) ? 'The better line' : "The engine's choice"}>
            <EvalLine line={better} fen={move.fen} from={shown.before} />
          </Lines>
        )}
        {over ? (
          <Text style={s.quiet}>{terminalText(over)}</Text>
        ) : ready ? (
          <Lines title="What comes next">
            {ready.position.lines.map((l) => (
              <EvalLine key={l.rank} line={l} fen={shown.subjectFen} from={shown.from} />
            ))}
          </Lines>
        ) : null}
      </NoteScroll>
    </View>
  );
}

/**
 * Moves from one position and how they rank. There is little room under the
 * board, so only the move on it is told in full; tap another to see that one.
 */
export function CompareNote({ set, comparison: { results, failed, comparison, nodes }, boardFen, current }: { set: CompareSet; comparison: ComparisonState; boardFen: string; current?: string }) {
  const { add, drop, close } = useCompare();
  const pin = usePreview((st) => st.pin);
  const full = set.moves.length >= MAX_COMPARED;
  const other = current && !set.moves.includes(current) ? current : undefined;
  const show = (uci: string, plies: number) => pin({ base: set.base, ucis: comparedLine(set, uci, results[uci]), at: set.prefix.length + plies });
  return (
    <View style={s.dock} testID="compare-note">
      <NoteScroll>
        <View style={s.head}>
          <Text style={s.title}>Compare</Text>
          {nodes ? <Text style={s.meta}>{nodes >= 1e6 ? `${nodes / 1e6}M` : `${nodes / 1e3}k`} positions each</Text> : null}
          <View style={s.flex} />
          <Link label="Done" onPress={close} testID="compare-done" />
        </View>
        <Text style={comparison ? s.verdict : s.quiet} testID="verdict">
          {comparison ? noBreak(comparison.verdict) : failed ? 'One of these moves could not be analysed' : set.moves.length < 2 ? 'Add a move to compare with' : 'Working it out'}
        </Text>
        <View style={s.moves}>
          {set.moves.map((uci, i) => {
            const r = results[uci];
            const end = comparison?.moves[i];
            const name = sanOfUci(set.fen, uci) ?? uci;
            return (
              <View key={uci} style={[s.move, uci === current && s.moveOn]}>
                <View style={s.moveHead}>
                  <Pressable onPress={() => show(uci, 1)} hitSlop={4} accessibilityRole="button" accessibilityHint="Shows it on the board" style={({ pressed }) => [s.name, pressed && s.pressed]} testID={`compared-${i}`}>
                    <Text style={s.nameText}>{name}</Text>
                    <Text style={s.eval}>{r ? formatEval(r.after.lines[0]) : ''}</Text>
                  </Pressable>
                  <Pressable onPress={() => drop(uci)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${name}`}>
                    <Icon name="close" color={color.text3} size={16} />
                  </Pressable>
                </View>
                {r && uci === current && <Text style={s.brief}>{noBreak(r.brief)}</Text>}
                {r && uci === current && !r.after.terminal && (
                  <View style={s.evalLine}>
                    <LineMoves fen={r.fenAfter} pv={r.after.lines[0]?.pvUci ?? []} base={set.base} prefix={[...set.prefix, uci]} />
                  </View>
                )}
                {uci === current && end?.notes.length ? (
                  <Text style={s.end} onPress={() => show(uci, end.endPly)} accessibilityRole="button" accessibilityHint="Shows the end of this line">
                    By the end of this line: {end.notes.join(' · ')}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
        <View style={s.foot}>
          {other ? (
            full ? (
              <Text style={s.meta}>Remove a move to add {sanOfUci(set.fen, other)}</Text>
            ) : (
              <Link label={`Add ${sanOfUci(set.fen, other)}`} onPress={() => add(other)} />
            )
          ) : full ? null : boardFen === set.fen ? (
            <Text style={s.meta}>Play a move on the board to add it</Text>
          ) : (
            <Link label="Add another move" onPress={() => showCompared(set)} testID="compare-add" />
          )}
          <View style={s.flex} />
          {comparison && <Link label="Keep lines" onPress={() => keepCompared(set, results)} testID="compare-keep" />}
        </View>
      </NoteScroll>
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  dock: { flex: 1, paddingHorizontal: space(5), paddingTop: space(2) },
  head: { flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 28 },
  title: { flexShrink: 1, fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  grade: { fontFamily: font.sans, color: color.text2 },
  eval: { fontFamily: font.mono, fontSize: 14, color: color.text2, fontVariant: ['tabular-nums'] },
  meta: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  sentence: { marginTop: space(1), fontFamily: font.serif, fontSize: 19, lineHeight: 26, color: color.text },
  verdict: { fontFamily: font.serif, fontSize: 16, lineHeight: 22, color: color.text },
  quiet: { marginTop: space(1), fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text3 },
  lines: { marginTop: space(3), paddingTop: space(2), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule },
  label: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  evalLine: { flexDirection: 'row', alignItems: 'flex-start', gap: space(2), minHeight: 28, paddingVertical: 2 },
  lineEval: { width: 48, fontFamily: font.mono, fontSize: 14, lineHeight: 24, color: color.text, fontVariant: ['tabular-nums'] },
  link: { height: 28, justifyContent: 'center' },
  linkText: { fontFamily: font.sansMedium, fontSize: 14, color: color.text },
  pressed: { opacity: 0.6 },
  moves: { marginTop: space(2) },
  move: { paddingVertical: 2, paddingLeft: space(3), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule, borderLeftWidth: 2, borderLeftColor: 'transparent' },
  moveOn: { borderLeftColor: color.accent },
  moveHead: { flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 28 },
  name: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  nameText: { flex: 1, fontFamily: font.serifMedium, fontSize: 18, color: color.text },
  brief: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  end: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: color.text3 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 40, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule },
});
