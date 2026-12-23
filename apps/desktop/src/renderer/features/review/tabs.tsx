import { useState } from 'react';
import type { Color, MoveClass } from '@margin/core/types';
import type { Phase } from '@margin/core/phase/divider';
import { MOTIF_LABEL, type Motif } from '@margin/core/tactics/motifs';
import { levelMark } from '@margin/core/level/level';
import { composeBubble, levelLine } from '@margin/core/explain/bubble';
import { motifPhrase } from '@margin/core/explain/phrases';
import type { MomentKind } from '@margin/core/pipeline/passes';
import { Choice, Empty, Section } from '../../design/components';
import { ClassGlyph } from '../../design/glyphs/ClassGlyph';
import { CLASS_LABEL } from '../../design/glyphs/glyphs';
import { capitalise, formatClock, formatPct, formatSpent, moveLabel } from '../../lib/format';
import type { ReviewTabProps } from '../../plugins/registry';
import { openingRecord, recordText } from '@margin/core/patterns/patterns';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/schema';
import type { ReviewData } from './useReviewData';
import { useApp } from '../../lib/appState';
import './tabs.css';

const COUNT_ORDER: MoveClass[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const PHASES: Phase[] = ['opening', 'middlegame', 'endgame'];

function plyLabel(data: ReviewData, i: number) {
  const p = data.plies[i]!;
  return `${moveLabel(p.moveNumber, p.color)} ${p.san}`;
}

function Pending() {
  return <p className="t-3 tab-pending">Available when the review finishes</p>;
}

function PlayerHead({ data }: { data: ReviewData }) {
  return (
    <>
      <span />
      <span className="col-head">{data.game.white.name}</span>
      <span className="col-head">{data.game.black.name}</span>
    </>
  );
}

/** Good finds, then finer points: what the grades alone don't show. */
function LevelLists({ data, onJump }: Pick<ReviewTabProps, 'data' | 'onJump'>) {
  const list = (want: 'finer' | 'credit') => data.plies.filter((p, i) => levelMark(data.classify?.moves[i], p.color, data.game.myColor) === want);
  const section = (title: string, plies: typeof data.plies) =>
    plies.length > 0 && (
      <Section title={title}>
        <ul className="level-list">
          {plies.map((p) => {
            const f = data.explain?.facts[p.index];
            return (
              <li key={p.index}>
                <button className="level-item" onClick={() => onJump(p.index + 1)}>
                  <span className="mono">{plyLabel(data, p.index)}</span>
                  <span className="t-2">{f && levelLine(f, data.game.myColor ? 'you' : 'neutral')}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </Section>
    );
  const [good, finer] = [list('credit'), list('finer')];
  if (!good.length && !finer.length) return null;
  return (
    <div className="level-lists">
      {section(data.game.myColor ? 'What you did well' : 'Good finds', good)}
      {section('Finer points', finer)}
    </div>
  );
}

export function ReportTab({ data, onJump }: ReviewTabProps) {
  const acc = data.accuracy;
  const summaries = useLiveQuery(() => db.gameSummary.toArray(), []);
  if (!acc) return <Pending />;
  const record = openingRecord(summaries ?? [], data.opening?.opening?.name, data.game.myColor);
  const phase = data.phase;
  const opening = data.opening;
  const moveAt = (ply: number | undefined) => (ply === undefined ? undefined : data.plies[ply] ? `move ${data.plies[ply]!.moveNumber}` : undefined);
  return (
    <div className="report">
      <CoachStory data={data} />
      <div className="report-figures">
        {(['w', 'b'] as Color[]).map((c) => {
          const p = c === 'w' ? data.game.white : data.game.black;
          const a = c === 'w' ? acc.white : acc.black;
          return (
            <div key={c} className="figure">
              <p className="figure-label t-2">
                <span className={`side-chip side-${c}`} /> {p.name}
                {data.game.myColor === c ? <span className="t-3"> · you</span> : null}
              </p>
              <p className="figure-value serif">{formatPct(a)}</p>
              <p className="figure-sub t-3">
                accuracy · {formatPct(acc.avgLoss[c], 1)} win% lost per move
              </p>
            </div>
          );
        })}
      </div>

      <div className="report-grid">
        <Section title="Accuracy by phase">
          <div className="table cols-3">
            <PlayerHead data={data} />
            {PHASES.map((ph) => (
              <Row key={ph} label={capitalise(ph)} w={formatPct(acc.byPhase[ph].w)} b={formatPct(acc.byPhase[ph].b)} />
            ))}
          </div>
        </Section>

        <Section title="Moves">
          <div className="table cols-3">
            <PlayerHead data={data} />
            {COUNT_ORDER.map((cls) => (
              <div key={cls} className="table-row">
                <span className="row-label">
                  <ClassGlyph cls={cls} size={14} /> {CLASS_LABEL[cls]}
                </span>
                <span className={`mono num ${acc.counts.w[cls] ? '' : 't-3'}`}>{acc.counts.w[cls]}</span>
                <span className={`mono num ${acc.counts.b[cls] ? '' : 't-3'}`}>{acc.counts.b[cls]}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Game outline">
          <dl className="facts">
            <dt>Opening</dt>
            <dd>{opening?.opening ? `${opening.opening.name} (${opening.opening.eco})` : 'Not in the openings book'}</dd>
            {record && (
              <>
                <dt>Your record</dt>
                <dd>
                  {recordText(record)} as {record.color === 'w' ? 'White' : 'Black'} in {record.games} games
                </dd>
              </>
            )}
            <dt>Left book</dt>
            <dd>{opening && opening.lastBookPly + 1 < data.plies.length ? plyLabel(data, opening.lastBookPly + 1) : '–'}</dd>
            <dt>Middlegame</dt>
            <dd>{phase?.middlegameStart !== undefined && phase.middlegameStart !== phase.endgameStart ? `From ${moveAt(phase.middlegameStart)}` : 'Not reached'}</dd>
            <dt>Endgame</dt>
            <dd>{phase?.endgameStart !== undefined ? `From ${moveAt(phase.endgameStart)}` : 'Not reached'}</dd>
            <dt>Result</dt>
            <dd>{data.game.termination ?? data.game.result}</dd>
          </dl>
        </Section>
      </div>
      <LevelLists data={data} onJump={onJump} />
      <p className="t-3 report-note">
        Accuracy is Lichess’s formula, applied to this review’s evaluations. chess.com keeps its formula private, so its numbers differ.
      </p>
    </div>
  );
}

function CoachStory({ data }: { data: ReviewData }) {
  const settings = useApp((s) => s.settings);
  const on = !!settings?.llm.enabled && !!settings.llm.hasKey && settings.coachPersona !== 'off';
  const c = data.coach;
  if (!on && !c) return null;
  if (!c) return data.complete ? <p className="coach-story t-3">The coach is reading the game</p> : null;
  return (
    <section className="coach-story">
      <p className="coach-story-text serif selectable">{c.story.map((s) => s.text).join(' ')}</p>
    </section>
  );
}

function Row({ label, w, b }: { label: string; w: string; b: string }) {
  return (
    <div className="table-row">
      <span className="row-label">{label}</span>
      <span className="mono num">{w}</span>
      <span className="mono num">{b}</span>
    </div>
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

export function MomentsTab({ data, ply, onJump }: ReviewTabProps) {
  const km = data.keyMoments;
  const persona = useApp((s) => s.settings?.coachPersona);
  /** The coach's comment when there is one, otherwise the same words the move panel shows. */
  const textFor = (i: number): string | undefined => {
    const coach = data.coach?.moments[i]?.text;
    if (coach) return coach;
    const f = data.explain?.facts[i];
    const p = data.plies[i];
    if (!f || !p) return undefined;
    const me = data.game.myColor;
    const perspective = !me ? 'neutral' : p.color === me ? 'you' : 'opponent';
    return composeBubble(f, { perspective, persona: persona && persona !== 'off' ? persona : 'warm', lastBook: data.opening?.lastBookPly === i }).sentence;
  };
  if (!km) return <Pending />;
  if (!km.moments.length) return <Empty title="A quiet game">No swings, only-moves or missed chances stood out.</Empty>;
  return (
    <ol className="moments">
      {km.moments.map((m) => (
        <li key={m.ply}>
          <button className={`moment ${ply === m.ply + 1 ? 'is-current' : ''}`} onClick={() => onJump(m.ply + 1)}>
            <span className="moment-move mono">{plyLabel(data, m.ply)}</span>
            <span className="moment-kind">
              <ClassGlyph cls={m.cls} size={14} /> {MOMENT_LABEL[m.kind]}
            </span>
            <span className="moment-text t-2">{textFor(m.ply)}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function TimeTab({ data, onJump }: ReviewTabProps) {
  const t = data.time;
  if (!t) return <Pending />;
  if (!t.hasClocks) return <Empty title="No clock data">This game’s PGN has no clock times, so time use can’t be analysed.</Empty>;
  const name = (c: Color) => (c === 'w' ? data.game.white.name : data.game.black.name);
  return (
    <div className="report-grid">
      <Section title="Time use">
        <div className="table cols-3">
          <PlayerHead data={data} />
          <Row label="Total" w={formatSpent(t.totals.w.usedMs)} b={formatSpent(t.totals.b.usedMs)} />
          <Row label="Per move" w={formatSpent(t.totals.w.avgMs)} b={formatSpent(t.totals.b.avgMs)} />
          {PHASES.map((ph) => (
            <Row key={ph} label={`${capitalise(ph)}, per move`} w={formatSpent(t.avgByPhase[ph].w)} b={formatSpent(t.avgByPhase[ph].b)} />
          ))}
          <Row
            label={`Moves under ${formatClock(t.troubleThresholdMs)}`}
            w={String(t.timeTrouble.w.moves)}
            b={String(t.timeTrouble.b.moves)}
          />
          <Row label="Errors in time trouble" w={String(t.timeTrouble.w.errors)} b={String(t.timeTrouble.b.errors)} />
        </div>
      </Section>
      <Section title="Longest thinks">
        <div className="list">
          {t.longestThinks.map((e) => (
            <button key={e.ply} className="list-row" onClick={() => onJump(e.ply + 1)}>
              <span className="mono list-move">{plyLabel(data, e.ply)}</span>
              <span className="mono num">{formatSpent(e.ms)}</span>
              <ClassGlyph cls={e.cls} size={14} />
              <span className="t-3">{e.critical ? 'Critical position' : ''}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Fast mistakes" aside="under 2 seconds">
        {t.fastErrors.length ? (
          <div className="list">
            {t.fastErrors.map((e) => (
              <button key={e.ply} className="list-row" onClick={() => onJump(e.ply + 1)}>
                <span className="mono list-move">{plyLabel(data, e.ply)}</span>
                <span className="mono num">{formatSpent(e.ms)}</span>
                <ClassGlyph cls={e.cls} size={14} />
                <span className="t-3">{name(data.plies[e.ply]!.color)}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="t-3 list-empty">None</p>
        )}
      </Section>
    </div>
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

export function MaterialTab({ data, onJump }: ReviewTabProps) {
  const m = data.material;
  if (!m) return <Pending />;
  const final = m.series[m.series.length - 1]!;
  const moveOf = (pos: number) => (pos === 0 ? 'the start' : `move ${data.plies[pos - 1]!.moveNumber}`);
  return (
    <div className="report-grid">
      <Section title="Captured" aside={final.balance === 0 ? 'Material is level at the end' : `${final.balance > 0 ? 'White' : 'Black'} ends ${Math.abs(final.balance)} up`}>
        <div className="table cols-3">
          <PlayerHead data={data} />
          {ROLE_ROWS.map(([role, label]) => (
            <Row key={role} label={label} w={String(m.captured.w[role] ?? 0)} b={String(m.captured.b[role] ?? 0)} />
          ))}
        </div>
      </Section>
      <Section title="Imbalances">
        {m.imbalances.length ? (
          <div className="list">
            {m.imbalances.map((s, i) => (
              <button key={i} className="list-row list-row-wide" onClick={() => onJump(s.from)}>
                <span>{IMBALANCE_LABEL[s.flag] ?? s.flag}</span>
                <span className="t-2">{s.side === 'both' ? 'Both' : s.side === 'w' ? 'White' : 'Black'}</span>
                <span className="t-3">
                  {moveOf(s.from)} to {s.to === m.series.length - 1 ? 'the end' : moveOf(s.to)}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="t-3 list-empty">Material stayed balanced in kind</p>
        )}
      </Section>
      <Section title="Pawn structure">
        <div className="table cols-structure">
          <span />
          <span className="col-head">Isolated</span>
          <span className="col-head">Doubled</span>
          <span className="col-head">Passed</span>
          {m.structure.flatMap((s) =>
            (['white', 'black'] as const).map((c) => (
              <div key={`${s.at}-${c}`} className="table-row">
                <span className="row-label">
                  {c === 'white' ? s.label : ''}
                  <span className="t-3"> {capitalise(c)}</span>
                </span>
                <span className="mono num">{s[c].isolated}</span>
                <span className="mono num">{s[c].doubled}</span>
                <span className="mono num">{s[c].passed}</span>
              </div>
            )),
          )}
        </div>
      </Section>
    </div>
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

export function EndgameTab({ data, onJump }: ReviewTabProps) {
  const tb = data.tablebase;
  if (!tb) return <Pending />;
  if (tb.firstProbed === undefined)
    return <Empty title="No tablebase position">The game never reached seven pieces or fewer, so there is no perfect-play verdict.</Empty>;
  const first = tb.probes[tb.firstProbed];
  const side = (fen: string) => (fen.split(' ')[1] === 'w' ? 'White' : 'Black');
  const fenAt = (i: number) => (i === 0 ? data.game.initialFen : data.plies[i - 1]!.fenAfter);
  const lastIdx = tb.probes.map((p, i) => (p ? i : -1)).filter((i) => i >= 0).pop()!;
  const last = tb.probes[lastIdx];
  return (
    <div className="report-grid">
      <Section title="Tablebase verdict" aside="Syzygy, via tablebase.lichess.ovh">
        <dl className="facts">
          <dt>First reached</dt>
          <dd>
            <button className="link" onClick={() => onJump(tb.firstProbed!)}>
              {tb.firstProbed === 0 ? 'Start' : `After ${plyLabel(data, tb.firstProbed - 1)}`}
            </button>
            {first ? `: ${side(fenAt(tb.firstProbed))} to move is ${TB_TEXT[first.category]}` : ': lookup failed'}
            {first?.dtz ? <span className="t-3"> · DTZ {Math.abs(first.dtz)}</span> : null}
          </dd>
          <dt>Final position</dt>
          <dd>{last ? `${side(fenAt(lastIdx))} to move is ${TB_TEXT[last.category]}` : '–'}</dd>
        </dl>
      </Section>
      <Section title="Moves that changed the result">
        {tb.changes.length ? (
          <div className="list">
            {tb.changes.map((c) => (
              <button key={c.ply} className="list-row list-row-wide" onClick={() => onJump(c.ply + 1)}>
                <span className="mono list-move">{plyLabel(data, c.ply)}</span>
                <span>
                  {capitalise(TB_TEXT[c.before]!.split(',')[0]!)} <span className="t-3">→</span> {TB_TEXT[c.after]!.split(',')[0]}
                </span>
                <span />
              </button>
            ))}
          </div>
        ) : (
          <p className="t-3 list-empty">Every move kept the theoretical result</p>
        )}
      </Section>
    </div>
  );
}

type TacticView = 'missed' | 'allowed' | 'played';

export function TacticsTab({ data, onJump }: ReviewTabProps) {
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
    <div className="tactics">
      <Choice
        value={view}
        onChange={setView}
        items={[
          { id: 'missed', label: 'Missed' },
          { id: 'allowed', label: 'Allowed' },
          { id: 'played', label: 'Played' },
        ]}
      />
      <p className="t-3 tactics-help">
        {view === 'missed'
          ? 'Tactics the best move had, at moves rated inaccuracy or worse.'
          : view === 'allowed'
            ? 'Tactics the opponent’s best reply had after an error.'
            : 'Tactics carried out in the game.'}
      </p>
      {rows.length ? (
        <div className="list">
          {rows.map(({ ply, m }, i) => (
            <button key={`${ply}-${i}`} className="list-row tactic-row" onClick={() => onJump(view === 'played' ? ply + 1 : ply + 1)}>
              <span className="mono list-move">{plyLabel(data, ply)}</span>
              <span>{MOTIF_LABEL[m.kind]}</span>
              <span className="t-2">
                <span className="mono">{lead(ply)}</span> {motifPhrase(m) ?? ''}
              </span>
              <span className="mono t-3 truncate">{m.lineSan.join(' ')}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="t-3 list-empty">None in this game</p>
      )}
    </div>
  );
}
