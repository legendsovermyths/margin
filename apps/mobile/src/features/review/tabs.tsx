import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Color, MoveClass } from '@margin/core/types';
import type { Phase } from '@margin/core/phase/divider';
import { MOTIF_LABEL, type Motif } from '@margin/core/tactics/motifs';
import { composeBubble } from '@margin/core/explain/bubble';
import { motifPhrase } from '@margin/core/explain/phrases';
import type { MomentKind } from '@margin/core/pipeline/passes';
import { capitalise, formatClock, formatPct, formatSpent, moveLabel } from '@margin/app/lib/format';
import { Choice } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { ClassGlyph } from './ClassGlyph';
import { CLASS_LABEL } from './glyphs';
import { perspectiveOf } from './logic';
import type { ReviewData } from './useReviewData';

export interface TabProps {
  data: ReviewData;
  ply: number;
  onJump(i: number): void;
}

export type TabId = 'report' | 'moments' | 'tactics' | 'time' | 'material' | 'endgame';

export const TABS: { id: TabId; label: string }[] = [
  { id: 'report', label: 'Report' },
  { id: 'moments', label: 'Key moments' },
  { id: 'tactics', label: 'Tactics' },
  { id: 'time', label: 'Time' },
  { id: 'material', label: 'Material' },
  { id: 'endgame', label: 'Endgame' },
];

export function ReviewTab({ id, ...props }: TabProps & { id: TabId }) {
  switch (id) {
    case 'report':
      return <ReportTab {...props} />;
    case 'moments':
      return <MomentsTab {...props} />;
    case 'tactics':
      return <TacticsTab {...props} />;
    case 'time':
      return <TimeTab {...props} />;
    case 'material':
      return <MaterialTab {...props} />;
    case 'endgame':
      return <EndgameTab {...props} />;
  }
}

const COUNT_ORDER: MoveClass[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const PHASES: Phase[] = ['opening', 'middlegame', 'endgame'];

function plyLabel(data: ReviewData, i: number) {
  const p = data.plies[i]!;
  return `${moveLabel(p.moveNumber, p.color)} ${p.san}`;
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

function Section({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <View style={s.section}>
      <View style={s.sectionHead}>
        <Text style={s.sectionTitle}>{title}</Text>
        {aside ? <Text style={s.aside}>{aside}</Text> : null}
      </View>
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

function ListRow({ onPress, current, children }: { onPress(): void; current?: boolean; children: ReactNode }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.listRow, current && s.listRowOn, pressed && s.pressed]} accessibilityRole="button">
      {children}
    </Pressable>
  );
}

function ReportTab({ data }: TabProps) {
  const acc = data.accuracy;
  if (!acc) return <Pending />;
  const phase = data.phase;
  const opening = data.opening;
  const moveAt = (ply: number | undefined) => (ply === undefined ? undefined : data.plies[ply] ? `move ${data.plies[ply]!.moveNumber}` : undefined);
  return (
    <View style={s.tab}>
      <View style={s.figures}>
        {(['w', 'b'] as Color[]).map((c) => {
          const p = c === 'w' ? data.game.white : data.game.black;
          return (
            <View key={c} style={s.figure}>
              <View style={s.figureLabel}>
                <View style={[s.chip, c === 'w' ? s.chipW : s.chipB]} />
                <Text style={s.figureName} numberOfLines={1}>
                  {p.name}
                  {data.game.myColor === c ? <Text style={s.dim}> · you</Text> : null}
                </Text>
              </View>
              <Text style={s.figureValue}>{formatPct(c === 'w' ? acc.white : acc.black)}</Text>
              <Text style={s.figureSub}>accuracy · {formatPct(acc.avgLoss[c], 1)} win% lost per move</Text>
            </View>
          );
        })}
      </View>

      <Section title="Accuracy by phase">
        <PlayerHead data={data} />
        {PHASES.map((ph) => (
          <Row key={ph} label={capitalise(ph)} w={formatPct(acc.byPhase[ph].w)} b={formatPct(acc.byPhase[ph].b)} />
        ))}
      </Section>

      <Section title="Moves">
        <PlayerHead data={data} />
        {COUNT_ORDER.map((cls) => (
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
      </Section>

      <Section title="Game outline">
        <Fact term="Opening">{opening?.opening ? `${opening.opening.name} (${opening.opening.eco})` : 'Not in the openings book'}</Fact>
        <Fact term="Left book">{opening && opening.lastBookPly + 1 < data.plies.length ? plyLabel(data, opening.lastBookPly + 1) : '–'}</Fact>
        <Fact term="Middlegame">
          {phase?.middlegameStart !== undefined && phase.middlegameStart !== phase.endgameStart ? `From ${moveAt(phase.middlegameStart)}` : 'Not reached'}
        </Fact>
        <Fact term="Endgame">{phase?.endgameStart !== undefined ? `From ${moveAt(phase.endgameStart)}` : 'Not reached'}</Fact>
        <Fact term="Result">{data.game.termination ?? data.game.result}</Fact>
      </Section>
      <Text style={s.note}>
        Accuracy uses the published Lichess method on Stockfish evaluations, so it runs close to but not exactly at chess.com’s numbers.
      </Text>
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

const MOMENT_LABEL: Record<MomentKind, string> = {
  brilliant: 'Brilliant idea',
  'missed-win': 'Missed chance',
  blunder: 'Blunder',
  mistake: 'Mistake',
  'turning-point': 'Turning point',
  'only-move': 'Only move found',
  tablebase: 'Tablebase result changed',
  critical: 'Critical position',
};

function MomentsTab({ data, ply, onJump }: TabProps) {
  const km = data.keyMoments;
  /** The same words the move panel shows for that move. */
  const textFor = (i: number): string | undefined => {
    const f = data.explain?.facts[i];
    const p = data.plies[i];
    return f && p ? composeBubble(f, { perspective: perspectiveOf(data.game.myColor, p.color), lastBook: data.opening?.lastBookPly === i }).sentence : undefined;
  };
  if (!km) return <Pending />;
  if (!km.moments.length) return <Quiet title="A quiet game">No swings, only-moves or missed chances stood out.</Quiet>;
  return (
    <View style={s.list}>
      {km.moments.map((m) => (
        <ListRow key={m.ply} onPress={() => onJump(m.ply + 1)} current={ply === m.ply + 1}>
          <View style={s.momentHead}>
            <Text style={s.move}>{plyLabel(data, m.ply)}</Text>
            <ClassGlyph cls={m.cls} size={14} />
            <Text style={s.rowText}>{MOMENT_LABEL[m.kind]}</Text>
          </View>
          {textFor(m.ply) ? <Text style={s.momentText}>{textFor(m.ply)}</Text> : null}
        </ListRow>
      ))}
    </View>
  );
}

function TimeTab({ data, onJump }: TabProps) {
  const t = data.time;
  if (!t) return <Pending />;
  if (!t.hasClocks) return <Quiet title="No clock data">This game’s PGN has no clock times, so time use can’t be analysed.</Quiet>;
  const name = (c: Color) => (c === 'w' ? data.game.white.name : data.game.black.name);
  return (
    <View style={s.tab}>
      <Section title="Time use">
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

function MaterialTab({ data, onJump }: TabProps) {
  const m = data.material;
  if (!m) return <Pending />;
  const final = m.series[m.series.length - 1]!;
  const moveOf = (pos: number) => (pos === 0 ? 'the start' : `move ${data.plies[pos - 1]!.moveNumber}`);
  return (
    <View style={s.tab}>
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

function EndgameTab({ data, onJump }: TabProps) {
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

function TacticsTab({ data, onJump }: TabProps) {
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
  figures: { flexDirection: 'row', gap: space(4) },
  figure: { flex: 1, gap: space(1) },
  figureLabel: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  figureName: { flex: 1, fontFamily: font.sans, fontSize: 13, color: color.text2 },
  figureValue: { fontFamily: font.serif, fontSize: 40, lineHeight: 46, color: color.text, fontVariant: ['tabular-nums'] },
  figureSub: { fontFamily: font.sans, fontSize: 12, lineHeight: 17, color: color.text3, fontVariant: ['tabular-nums'] },
  chip: { width: 10, height: 10, borderRadius: 2, borderWidth: StyleSheet.hairlineWidth, borderColor: color.ruleStrong },
  chipW: { backgroundColor: '#d9d4c7' },
  chipB: { backgroundColor: '#2a2c31' },
  fact: { flexDirection: 'row', gap: space(3), paddingVertical: space(2), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  factTerm: { width: 104, fontFamily: font.sans, fontSize: 13, lineHeight: 20, color: color.text3 },
  factValue: { flex: 1 },
  note: { fontFamily: font.sans, fontSize: 12, lineHeight: 18, color: color.text3 },
  list: { gap: 0 },
  listRow: { paddingVertical: space(3), gap: space(1), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  listRowOn: { borderLeftWidth: 2, borderLeftColor: color.accent, paddingLeft: space(3) },
  pressed: { backgroundColor: color.surface },
  momentHead: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  thinkRow: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  move: { fontFamily: font.mono, fontSize: 13, color: color.text, minWidth: 72, fontVariant: ['tabular-nums'] },
  momentText: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  mono: { fontFamily: font.mono, color: color.text },
  lineSan: { fontFamily: font.mono, fontSize: 12, color: color.text3 },
  help: { fontFamily: font.sans, fontSize: 13, lineHeight: 19, color: color.text3 },
  link: { color: color.text, textDecorationLine: 'underline', textDecorationColor: color.ruleStrong },
});
