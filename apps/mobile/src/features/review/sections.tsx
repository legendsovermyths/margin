import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Color, MoveClass } from '@margin/core/types';
import type { Phase } from '@margin/core/phase/divider';
import { MOTIF_LABEL, type Motif } from '@margin/core/tactics/motifs';
import { levelLine } from '@margin/core/explain/bubble';
import { levelMark } from '@margin/core/level/level';
import { motifPhrase } from '@margin/core/explain/phrases';
import type { MomentKind } from '@margin/core/pipeline/passes';
import { capitalise, formatClock, formatPct, formatSpent, moveLabel } from '@margin/app/lib/format';
import { Choice } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { ClassGlyph } from './ClassGlyph';
import { ClockChart, MaterialChart } from './EvalGraph';
import { CLASS_LABEL } from './glyphs';
import type { ReviewData } from './useReviewData';

interface SectionProps {
  data: ReviewData;
  onJump(i: number): void;
}

/**
 * The rest of the report under the summary's headline, one section after
 * another: the moves by class, accuracy by phase, tactics, time, material and
 * the endgame. Tapping a move goes to the review at that move.
 */
export function ReportSections({ data, onJump }: SectionProps) {
  return (
    <View style={s.sections}>
      <LevelSection data={data} onJump={onJump} />
      <MovesSection data={data} />
      <TacticsSection data={data} onJump={onJump} />
      <TimeSection data={data} onJump={onJump} />
      <MaterialSection data={data} onJump={onJump} />
      {data.tablebase?.firstProbed !== undefined && <EndgameSection data={data} onJump={onJump} />}
      <Text style={s.note}>
        Accuracy is Lichess’s formula, applied to this review’s evaluations. chess.com keeps its formula private, so its numbers differ.
      </Text>
    </View>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <Text style={s.heading} accessibilityRole="header">
      {children}
    </Text>
  );
}

const COUNT_ORDER: MoveClass[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const PHASES: Phase[] = ['opening', 'middlegame', 'endgame'];

function plyLabel(data: ReviewData, i: number) {
  const p = data.plies[i]!;
  return `${moveLabel(p.moveNumber, p.color)} ${p.san}`;
}

/** Good finds, then finer points: what the grades alone don't show. */
function LevelSection({ data, onJump }: SectionProps) {
  const mine = data.game.myColor;
  const list = (want: 'finer' | 'credit') => data.plies.filter((p, i) => levelMark(data.classify?.moves[i], p.color, mine) === want);
  const part = (title: string, plies: typeof data.plies) =>
    plies.length > 0 && (
      <View>
        <Heading>{title}</Heading>
        {plies.map((p) => {
          const f = data.explain?.facts[p.index];
          return (
            <Pressable key={p.index} onPress={() => onJump(p.index + 1)} accessibilityRole="button" style={({ pressed }) => [s.levelItem, pressed && s.levelPressed]}>
              <Text style={s.levelMove}>{plyLabel(data, p.index)}</Text>
              <Text style={s.levelText}>{f && levelLine(f, mine ? 'you' : 'neutral')}</Text>
            </Pressable>
          );
        })}
      </View>
    );
  return (
    <>
      {part(mine ? 'What you did well' : 'Good finds', list('credit'))}
      {part('Finer points', list('finer'))}
    </>
  );
}

function Pending() {
  return <Text style={s.pending}>Available when the review finishes</Text>;
}

/** A section with nothing to show, and why. */
function Quiet({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={s.quiet}>
      <Text style={s.quietTitle}>{title}</Text>
      <Text style={s.quietText}>{children}</Text>
    </View>
  );
}

function Section({ title, aside, children }: { title?: string; aside?: string; children: ReactNode }) {
  return (
    <View style={s.section}>
      {title !== undefined && (
        <View style={s.sectionHead}>
          <Text style={s.sectionTitle}>{title}</Text>
          {aside ? <Text style={s.aside}>{aside}</Text> : null}
        </View>
      )}
      {children}
    </View>
  );
}

/** A label and a figure for White and for Black. */
function Row({ label, w, b, dimW, dimB }: { label: ReactNode; w: string; b: string; dimW?: boolean; dimB?: boolean }) {
  return (
    <View style={s.row}>
      <View style={s.rowLabel}>{typeof label === 'string' ? <Text style={s.rowText}>{label}</Text> : label}</View>
      <Text style={[s.num, dimW && s.dim]}>{w}</Text>
      <Text style={[s.num, dimB && s.dim]}>{b}</Text>
    </View>
  );
}

function PlayerHead({ data }: { data: ReviewData }) {
  return (
    <View style={s.row}>
      <View style={s.rowLabel} />
      <Text style={s.colHead} numberOfLines={1}>
        {data.game.white.name}
      </Text>
      <Text style={s.colHead} numberOfLines={1}>
        {data.game.black.name}
      </Text>
    </View>
  );
}

function ListRow({ onPress, children }: { onPress(): void; children: ReactNode }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.listRow, pressed && s.pressed]} accessibilityRole="button">
      {children}
    </Pressable>
  );
}

function MovesSection({ data }: { data: ReviewData }) {
  const acc = data.accuracy;
  return (
    <View style={s.group}>
      <Heading>Moves</Heading>
      {!acc ? (
        <Pending />
      ) : (
        <>
          <View>
            <PlayerHead data={data} />
            {COUNT_ORDER.filter((cls) => acc.counts.w[cls] || acc.counts.b[cls]).map((cls) => (
              <Row
                key={cls}
                label={
                  <View style={s.glyphLabel}>
                    <ClassGlyph cls={cls} size={14} />
                    <Text style={s.rowText}>{CLASS_LABEL[cls]}</Text>
                  </View>
                }
                w={String(acc.counts.w[cls])}
                b={String(acc.counts.b[cls])}
                dimW={!acc.counts.w[cls]}
                dimB={!acc.counts.b[cls]}
              />
            ))}
          </View>
          <Section title="Accuracy by phase">
            <PlayerHead data={data} />
            {PHASES.map((ph) => (
              <Row key={ph} label={capitalise(ph)} w={formatPct(acc.byPhase[ph].w)} b={formatPct(acc.byPhase[ph].b)} dimW={acc.byPhase[ph].w === undefined} dimB={acc.byPhase[ph].b === undefined} />
            ))}
            <Row label="Win chances lost per move" w={formatPct(acc.avgLoss.w, 1)} b={formatPct(acc.avgLoss.b, 1)} />
          </Section>
        </>
      )}
    </View>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <View style={s.fact}>
      <Text style={s.factTerm}>{term}</Text>
      <View style={s.factValue}>{typeof children === 'string' ? <Text style={s.rowText}>{children}</Text> : children}</View>
    </View>
  );
}

/** What a key moment was, for moments that aren't errors. */
export const MOMENT_LABEL: Record<MomentKind, string> = {
  brilliant: 'Brilliant idea',
  'missed-win': 'Missed chance',
  blunder: 'Blunder',
  mistake: 'Mistake',
  'turning-point': 'Turning point',
  'only-move': 'Only move found',
  tablebase: 'Tablebase result changed',
  critical: 'Critical position',
};

function TimeSection(props: SectionProps) {
  return (
    <View style={s.group}>
      <Heading>Time</Heading>
      <TimeBody {...props} />
    </View>
  );
}

function TimeBody({ data, onJump }: SectionProps) {
  const t = data.time;
  if (!t) return <Pending />;
  if (!t.hasClocks) return <Quiet title="No clock data">This game’s PGN has no clock times, so time use can’t be analysed.</Quiet>;
  const name = (c: Color) => (c === 'w' ? data.game.white.name : data.game.black.name);
  return (
    <View style={s.tab}>
      <ClockChart data={data} />
      <Section>
        <PlayerHead data={data} />
        <Row label="Total" w={formatSpent(t.totals.w.usedMs)} b={formatSpent(t.totals.b.usedMs)} />
        <Row label="Per move" w={formatSpent(t.totals.w.avgMs)} b={formatSpent(t.totals.b.avgMs)} />
        {PHASES.map((ph) => (
          <Row key={ph} label={`${capitalise(ph)}, per move`} w={formatSpent(t.avgByPhase[ph].w)} b={formatSpent(t.avgByPhase[ph].b)} />
        ))}
        <Row label={`Moves under ${formatClock(t.troubleThresholdMs)}`} w={String(t.timeTrouble.w.moves)} b={String(t.timeTrouble.b.moves)} />
        <Row label="Errors in time trouble" w={String(t.timeTrouble.w.errors)} b={String(t.timeTrouble.b.errors)} />
      </Section>
      <Section title="Longest thinks">
        {t.longestThinks.map((e) => (
          <ListRow key={e.ply} onPress={() => onJump(e.ply + 1)}>
            <View style={s.thinkRow}>
              <Text style={s.move}>{plyLabel(data, e.ply)}</Text>
              <Text style={s.numInline}>{formatSpent(e.ms)}</Text>
              <ClassGlyph cls={e.cls} size={14} />
              <Text style={s.dimText}>{e.critical ? 'Critical position' : ''}</Text>
            </View>
          </ListRow>
        ))}
      </Section>
      <Section title="Fast mistakes" aside="under 2 seconds">
        {t.fastErrors.length ? (
          t.fastErrors.map((e) => (
            <ListRow key={e.ply} onPress={() => onJump(e.ply + 1)}>
              <View style={s.thinkRow}>
                <Text style={s.move}>{plyLabel(data, e.ply)}</Text>
                <Text style={s.numInline}>{formatSpent(e.ms)}</Text>
                <ClassGlyph cls={e.cls} size={14} />
                <Text style={s.dimText} numberOfLines={1}>
                  {name(data.plies[e.ply]!.color)}
                </Text>
              </View>
            </ListRow>
          ))
        ) : (
          <Text style={s.pending}>None</Text>
        )}
      </Section>
    </View>
  );
}

const ROLE_ROWS = [
  ['queen', 'Queens'],
  ['rook', 'Rooks'],
  ['bishop', 'Bishops'],
  ['knight', 'Knights'],
  ['pawn', 'Pawns'],
] as const;

const IMBALANCE_LABEL: Record<string, string> = {
  'bishop-pair': 'Bishop pair',
  'exchange-up': 'Exchange up',
  'minor-for-pawns': 'Piece for pawns',
  'queen-for-pieces': 'Pieces for the queen',
  'opposite-bishops': 'Opposite-coloured bishops',
};

function MaterialSection(props: SectionProps) {
  return (
    <View style={s.group}>
      <Heading>Material</Heading>
      <MaterialBody {...props} />
    </View>
  );
}

function MaterialBody({ data, onJump }: SectionProps) {
  const m = data.material;
  if (!m) return <Pending />;
  const final = m.series[m.series.length - 1]!;
  const moveOf = (pos: number) => (pos === 0 ? 'the start' : `move ${data.plies[pos - 1]!.moveNumber}`);
  return (
    <View style={s.tab}>
      <MaterialChart data={data} />
      <Section title="Captured" aside={final.balance === 0 ? 'Material is level at the end' : `${final.balance > 0 ? 'White' : 'Black'} ends ${Math.abs(final.balance)} up`}>
        <PlayerHead data={data} />
        {ROLE_ROWS.map(([role, label]) => (
          <Row key={role} label={label} w={String(m.captured.w[role] ?? 0)} b={String(m.captured.b[role] ?? 0)} />
        ))}
      </Section>
      <Section title="Imbalances">
        {m.imbalances.length ? (
          m.imbalances.map((sp, i) => (
            <ListRow key={i} onPress={() => onJump(sp.from)}>
              <View style={s.thinkRow}>
                <Text style={s.rowText}>{IMBALANCE_LABEL[sp.flag] ?? sp.flag}</Text>
                <Text style={s.dimText2}>{sp.side === 'both' ? 'Both' : sp.side === 'w' ? 'White' : 'Black'}</Text>
              </View>
              <Text style={s.dimText}>
                {capitalise(moveOf(sp.from))} to {sp.to === m.series.length - 1 ? 'the end' : moveOf(sp.to)}
              </Text>
            </ListRow>
          ))
        ) : (
          <Text style={s.pending}>Material stayed balanced in kind</Text>
        )}
      </Section>
      <Section title="Pawn structure">
        <View style={s.row}>
          <View style={s.rowLabel} />
          <Text style={s.colHeadNarrow}>Isolated</Text>
          <Text style={s.colHeadNarrow}>Doubled</Text>
          <Text style={s.colHeadNarrow}>Passed</Text>
        </View>
        {m.structure.flatMap((st) =>
          (['white', 'black'] as const).map((c) => (
            <View key={`${st.at}-${c}`} style={s.row}>
              <View style={s.rowLabel}>
                <Text style={s.rowText} numberOfLines={1}>
                  {c === 'white' ? `${st.label} ` : ''}
                  <Text style={s.dim}>{capitalise(c)}</Text>
                </Text>
              </View>
              <Text style={s.numNarrow}>{st[c].isolated}</Text>
              <Text style={s.numNarrow}>{st[c].doubled}</Text>
              <Text style={s.numNarrow}>{st[c].passed}</Text>
            </View>
          )),
        )}
      </Section>
    </View>
  );
}

const TB_TEXT: Record<string, string> = {
  win: 'winning',
  'cursed-win': 'winning, but drawn by the 50-move rule',
  'maybe-win': 'probably winning',
  draw: 'a draw',
  unknown: 'unknown',
  'maybe-loss': 'probably losing',
  'blessed-loss': 'losing, but saved by the 50-move rule',
  loss: 'losing',
};

function EndgameSection(props: SectionProps) {
  return (
    <View style={s.group}>
      <Heading>Endgame</Heading>
      <EndgameBody {...props} />
    </View>
  );
}

function EndgameBody({ data, onJump }: SectionProps) {
  const tb = data.tablebase;
  if (!tb) return <Pending />;
  if (tb.firstProbed === undefined) return <Quiet title="No tablebase position">The game never reached seven pieces or fewer, so there is no perfect-play verdict.</Quiet>;
  const first = tb.probes[tb.firstProbed];
  const side = (fen: string) => (fen.split(' ')[1] === 'w' ? 'White' : 'Black');
  const fenAt = (i: number) => (i === 0 ? data.game.initialFen : data.plies[i - 1]!.fenAfter);
  const lastIdx = tb.probes
    .map((p, i) => (p ? i : -1))
    .filter((i) => i >= 0)
    .pop();
  const last = lastIdx === undefined ? undefined : tb.probes[lastIdx];
  const firstProbed = tb.firstProbed;
  return (
    <View style={s.tab}>
      <Section title="Tablebase verdict" aside="Syzygy, via tablebase.lichess.ovh">
        <Fact term="First reached">
          <Text style={s.rowText}>
            <Text style={s.link} onPress={() => onJump(firstProbed)}>
              {firstProbed === 0 ? 'Start' : `After ${plyLabel(data, firstProbed - 1)}`}
            </Text>
            {first ? `: ${side(fenAt(firstProbed))} to move is ${TB_TEXT[first.category]}` : ': lookup failed'}
            {first?.dtz ? <Text style={s.dim}> · DTZ {Math.abs(first.dtz)}</Text> : null}
          </Text>
        </Fact>
        <Fact term="Final position">{last && lastIdx !== undefined ? `${side(fenAt(lastIdx))} to move is ${TB_TEXT[last.category]}` : '–'}</Fact>
      </Section>
      <Section title="Moves that changed the result">
        {tb.changes.length ? (
          tb.changes.map((c) => (
            <ListRow key={c.ply} onPress={() => onJump(c.ply + 1)}>
              <View style={s.thinkRow}>
                <Text style={s.move}>{plyLabel(data, c.ply)}</Text>
                <Text style={s.rowText}>
                  {capitalise(TB_TEXT[c.before]!.split(',')[0]!)} <Text style={s.dim}>→</Text> {TB_TEXT[c.after]!.split(',')[0]}
                </Text>
              </View>
            </ListRow>
          ))
        ) : (
          <Text style={s.pending}>Every move kept the theoretical result</Text>
        )}
      </Section>
    </View>
  );
}

type TacticView = 'missed' | 'allowed' | 'played';

function TacticsSection(props: SectionProps) {
  return (
    <View style={s.group}>
      <Heading>Tactics</Heading>
      <TacticsBody {...props} />
    </View>
  );
}

function TacticsBody({ data, onJump }: SectionProps) {
  const [view, setView] = useState<TacticView>('missed');
  const t = data.tactics;
  if (!t) return <Pending />;
  const source = view === 'missed' ? t.missed : view === 'allowed' ? t.threats : t.played;
  const rows: { ply: number; m: Motif }[] = [];
  source.forEach((ms, ply) => ms.forEach((m) => rows.push({ ply, m })));
  const lead = (ply: number) => {
    const p = data.plies[ply]!;
    if (view === 'played') return p.san;
    if (view === 'missed') return data.explain?.facts[ply]?.bestSan ?? '';
    return data.explain?.facts[ply]?.replyLineSan[0] ?? '';
  };
  return (
    <View style={s.tab}>
      <Choice
        label="Tactics"
        value={view}
        onChange={setView}
        items={[
          { id: 'missed', label: 'Missed' },
          { id: 'allowed', label: 'Allowed' },
          { id: 'played', label: 'Played' },
        ]}
      />
      <Text style={s.help}>
        {view === 'missed'
          ? 'Tactics the best move had, at moves rated inaccuracy or worse.'
          : view === 'allowed'
            ? 'Tactics the opponent’s best reply had after an error.'
            : 'Tactics carried out in the game.'}
      </Text>
      {rows.length ? (
        <View style={s.list}>
          {rows.map(({ ply, m }, i) => (
            <ListRow key={`${ply}-${i}`} onPress={() => onJump(ply + 1)}>
              <View style={s.thinkRow}>
                <Text style={s.move}>{plyLabel(data, ply)}</Text>
                <Text style={s.rowText}>{MOTIF_LABEL[m.kind]}</Text>
              </View>
              <Text style={s.momentText}>
                <Text style={s.mono}>{lead(ply)}</Text> {motifPhrase(m) ?? ''}
              </Text>
              {m.lineSan.length ? (
                <Text style={s.lineSan} numberOfLines={1}>
                  {m.lineSan.join(' ')}
                </Text>
              ) : null}
            </ListRow>
          ))}
        </View>
      ) : (
        <Text style={s.pending}>None in this game</Text>
      )}
    </View>
  );
}

const NUM_W = 64;

const s = StyleSheet.create({
  levelItem: { flexDirection: 'row', gap: space(3), minHeight: 44, paddingVertical: space(3), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  levelPressed: { opacity: 0.6 },
  levelMove: { width: 92, fontFamily: font.mono, fontSize: 15, lineHeight: 22, color: color.text },
  levelText: { flex: 1, fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
  sections: { gap: space(10) },
  group: { gap: space(4) },
  heading: { fontFamily: font.serifMedium, fontSize: 21, lineHeight: 28, color: color.text },
  tab: { gap: space(6) },
  pending: { fontFamily: font.sans, fontSize: 14, color: color.text3, paddingVertical: space(2) },
  quiet: { gap: space(1), paddingVertical: space(1) },
  quietTitle: { fontFamily: font.sansMedium, fontSize: 14, lineHeight: 20, color: color.text },
  quietText: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  section: { gap: space(1) },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space(2), marginBottom: space(1) },
  sectionTitle: { fontFamily: font.serifMedium, fontSize: 18, color: color.text },
  aside: { flexShrink: 1, fontFamily: font.sans, fontSize: 12, color: color.text3, textAlign: 'right' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 30, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  rowLabel: { flex: 1, justifyContent: 'center' },
  rowText: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text },
  glyphLabel: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  num: { width: NUM_W, textAlign: 'right', fontFamily: font.mono, fontSize: 13, color: color.text, fontVariant: ['tabular-nums'] },
  numNarrow: { width: 60, textAlign: 'right', fontFamily: font.mono, fontSize: 13, color: color.text, fontVariant: ['tabular-nums'] },
  numInline: { fontFamily: font.mono, fontSize: 13, color: color.text, fontVariant: ['tabular-nums'] },
  colHead: { width: NUM_W, textAlign: 'right', fontFamily: font.sans, fontSize: 12, color: color.text3 },
  colHeadNarrow: { width: 60, textAlign: 'right', fontFamily: font.sans, fontSize: 12, color: color.text3 },
  dim: { color: color.text3 },
  dimText: { flexShrink: 1, fontFamily: font.sans, fontSize: 13, color: color.text3 },
  dimText2: { fontFamily: font.sans, fontSize: 13, color: color.text2 },
  fact: { flexDirection: 'row', gap: space(3), paddingVertical: space(2), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  factTerm: { width: 104, fontFamily: font.sans, fontSize: 13, lineHeight: 20, color: color.text3 },
  factValue: { flex: 1 },
  note: { fontFamily: font.sans, fontSize: 12, lineHeight: 18, color: color.text3 },
  list: { gap: 0 },
  listRow: { paddingVertical: space(3), gap: space(1), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  pressed: { backgroundColor: color.surface },
  thinkRow: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  move: { fontFamily: font.mono, fontSize: 13, color: color.text, minWidth: 72, fontVariant: ['tabular-nums'] },
  momentText: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  mono: { fontFamily: font.mono, color: color.text },
  lineSan: { fontFamily: font.mono, fontSize: 12, color: color.text3 },
  help: { fontFamily: font.sans, fontSize: 13, lineHeight: 19, color: color.text3 },
  link: { color: color.text, textDecorationLine: 'underline', textDecorationColor: color.ruleStrong },
});
