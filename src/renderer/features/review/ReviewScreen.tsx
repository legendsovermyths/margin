import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import type { Color, EngineLine, MoveClass } from '@shared/types';
import { formatEval } from '@core/maths/winprob';
import { isError } from '@core/classify/classify';
import { Button, Empty, Kbd, Tabs } from '../../design/components';
import { ClassGlyph } from '../../design/glyphs/ClassGlyph';
import { CLASS_LABEL, boardGlyph } from '../../design/glyphs/glyphs';
import { useAnalysis } from '../../analysis/manager';
import { useApp } from '../../lib/appState';
import { formatClock, formatDate, formatSpent, formatTc, moveLabel } from '../../lib/format';
import { numberedLine } from '../../lib/san';
import { play, soundFor } from '../../lib/sound';
import { moveArrow } from '../../lib/arrows';
import { useTween } from '../../lib/useTween';
import { reviewTabs } from '../../plugins/registry';
import { Board } from './Board';
import { EvalGraph, type GraphMode } from './EvalGraph';
import { RetryMode } from './RetryMode';
import { exportAnnotatedPgn } from './exportPgn';
import { useExplanation } from './useExplanation';
import { ensureCoach } from '../coach/coach';
import { useReviewData, type ReviewData } from './useReviewData';
import './review.css';

const MARGIN_CLASSES: ReadonlySet<MoveClass> = new Set(['brilliant', 'great', 'miss', 'inaccuracy', 'mistake', 'blunder']);

export function ReviewScreen() {
  const { id = '' } = useParams();
  const gameId = decodeURIComponent(id);
  const data = useReviewData(gameId);
  const navigate = useNavigate();
  if (data === undefined) return null;
  if (data === null)
    return (
      <div className="review-missing">
        <Empty title="This game is no longer in your library">
          <Button onClick={() => navigate('/')}>Back to library</Button>
        </Empty>
      </div>
    );
  return <Review key={gameId} data={data} />;
}

function Review({ data }: { data: ReviewData }) {
  const { game, plies } = data;
  const navigate = useNavigate();
  const N = plies.length;
  const [cursor, setCursor] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showBest, setShowBest] = useState(true);
  const [mode, setMode] = useState<GraphMode>('eval');
  const tabs = reviewTabs().filter((t) => !t.available || t.available(data));
  const [tab, setTab] = useState(tabs[0]?.id ?? 'report');
  const [retry, setRetry] = useState(false);
  const enqueue = useAnalysis((s) => s.enqueue);
  const engineReady = useApp((s) => s.engine?.state === 'ready');
  const queued = useAnalysis((s) => s.queue.includes(game.id));
  const failed = useAnalysis((s) => s.errors[game.id]);
  // Games reviewed before the coach existed, or after a persona change, get a story on open.
  useEffect(() => {
    if (data.complete) void ensureCoach(game.id);
  }, [data.complete, game.id]);
  const progress = useAnalysis((s) => (s.currentId === game.id ? s.progress : undefined));

  // Start the review automatically when an unreviewed game is opened.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || game.analysedAt || !engineReady || data.analysing || queued) return;
    started.current = true;
    enqueue([game.id], { front: true });
  }, [game.analysedAt, game.id, engineReady, data.analysing, queued, enqueue]);

  const baseOrientation: Color = game.myColor ?? 'w';
  const orientation: 'white' | 'black' = (baseOrientation === 'w') !== flipped ? 'white' : 'black';
  const mine = game.myColor;
  const errorPlies = useMemo(
    () => (data.classify?.moves ?? []).map((m, i) => (isError(m.cls) && (!mine || plies[i]!.color === mine) ? i : -1)).filter((i) => i >= 0),
    [data.classify, mine, plies],
  );

  const jump = useCallback((i: number) => setCursor(Math.max(0, Math.min(N, i))), [N]);
  const nextError = useCallback(
    (dir: 1 | -1) => {
      const target = dir === 1 ? errorPlies.find((p) => p + 1 > cursor) : [...errorPlies].reverse().find((p) => p + 1 < cursor);
      if (target !== undefined) jump(target + 1);
    },
    [errorPlies, cursor, jump],
  );

  useEffect(() => {
    if (retry) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      if (k === 'ArrowLeft') jump(cursor - 1);
      else if (k === 'ArrowRight') jump(cursor + 1);
      else if (k === 'ArrowUp' || k === 'Home') jump(0);
      else if (k === 'ArrowDown' || k === 'End') jump(N);
      else if (k === 'f') setFlipped((f) => !f);
      else if (k === 'b') setShowBest((s) => !s);
      else if (k === 'n') nextError(1);
      else if (k === 'p') nextError(-1);
      else if (k === 'r' && errorPlies.length && data.complete) setRetry(true);
      else if (k === 'a') navigate(`/analysis?game=${encodeURIComponent(game.id)}&ply=${cursor}`);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cursor, N, jump, nextError, retry, errorPlies.length, data.complete, navigate, game.id]);

  const soundOn = useApp((s) => s.settings?.sound ?? true);
  const lastCursor = useRef(cursor);
  useEffect(() => {
    if (cursor === lastCursor.current) return;
    lastCursor.current = cursor;
    if (!soundOn || cursor === 0) return;
    play(soundFor(plies[cursor - 1]!, cursor === N, game.result !== '*'));
  }, [cursor, soundOn, plies, N, game.result]);

  const ply = cursor > 0 ? plies[cursor - 1] : undefined;
  const cls = ply ? data.classify?.moves[cursor - 1] : undefined;
  const fen = ply ? ply.fenAfter : game.initialFen;
  const before = cursor > 0 ? data.evals[cursor - 1] : undefined;

  const shapes = useMemo<DrawShape[]>(() => {
    const out: DrawShape[] = [];
    if (!ply) return out;
    const best = before?.lines[0]?.pvUci[0];
    if (showBest && best && cls && !cls.isTopMove && cls.cls !== 'book' && cls.cls !== 'forced' && best !== ply.uci) {
      out.push(moveArrow(best, orientation));
    }
    if (cls) out.push({ orig: ply.uci.slice(2, 4) as Key, customSvg: { html: boardGlyph(cls.cls) } });
    return out;
  }, [ply, before, cls, showBest, orientation]);

  if (retry && data.classify) {
    return (
      <div className="review">
        <RetryMode data={data} plyIndices={errorPlies} orientation={orientation} onExit={() => setRetry(false)} />
      </div>
    );
  }

  const ActiveTab = tabs.find((t) => t.id === tab)?.component;
  const resultText = game.result === '1/2-1/2' ? '½–½' : game.result.replace('-', '–');

  return (
    <div className="review">
      <header className="review-head">
        <div className="review-title">
          <h1 className="serif review-players">
            {game.white.name}
            {game.white.rating ? <span className="review-rating mono">{game.white.rating}</span> : null}
            <span className="review-vs">{resultText}</span>
            {game.black.name}
            {game.black.rating ? <span className="review-rating mono">{game.black.rating}</span> : null}
          </h1>
          <p className="review-meta t-3">
            {[
              data.opening?.opening ? `${data.opening.opening.eco} ${data.opening.opening.name}` : undefined,
              formatDate(game.playedAt, true),
              `${formatTc(game.timeControl)}${game.timeClass !== 'unknown' ? ` ${game.timeClass}` : ''}`,
              game.termination,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="review-actions">
          {data.complete && errorPlies.length > 0 && (
            <Button variant="quiet" onClick={() => setRetry(true)}>
              Retry mistakes <Kbd>r</Kbd>
            </Button>
          )}
          {data.complete && (
            <Button variant="quiet" onClick={() => void exportAnnotatedPgn(data)}>
              Export PGN
            </Button>
          )}
          <Button variant="quiet" onClick={() => navigate(`/analysis?game=${encodeURIComponent(game.id)}&ply=${cursor}`)} title="Open this position on the analysis board (a)">
            Analyse from here
          </Button>
          {game.url && (
            <Button variant="quiet" onClick={() => void window.margin.app.openExternal(game.url!)}>
              chess.com
            </Button>
          )}
        </div>
      </header>

      <div className="review-top">
        <EvalBar win={data.winsWhite[cursor]} line={data.evals[cursor]?.lines[0]} orientation={orientation} />
        <div className="board-col">
          <PlayerLine data={data} color={orientation === 'white' ? 'b' : 'w'} cursor={cursor} />
          <Board
            fen={fen}
            orientation={orientation}
            lastMove={ply ? [ply.uci.slice(0, 2), ply.uci.slice(2, 4)] : undefined}
            check={ply?.isCheck}
            shapes={shapes}
          />
          <PlayerLine data={data} color={orientation === 'white' ? 'w' : 'b'} cursor={cursor} />
        </div>
        <div className="side">
          <MovePanel
            data={data}
            cursor={cursor}
            status={
              data.analysing
                ? `${progress?.label ?? 'Starting'}${progress?.detail ? ` · ${progress.detail}` : ''}`
                : failed
                  ? `Review failed: ${failed}`
                  : queued
                    ? 'Waiting for another review to finish'
                    : undefined
            }
            onReview={engineReady && !data.analysing && !queued ? () => enqueue([game.id], { front: true }) : undefined}
          />
          <Scoresheet data={data} cursor={cursor} onJump={jump} />
          <div className="side-keys t-3">
            <span>
              <Kbd>←</Kbd> <Kbd>→</Kbd> moves
            </span>
            <span>
              <Kbd>n</Kbd> <Kbd>p</Kbd> mistakes
            </span>
            <span>
              <Kbd>f</Kbd> flip
            </span>
            <span>
              <Kbd>b</Kbd> best move
            </span>
          </div>
        </div>
      </div>

      <EvalGraph
        data={data}
        cursor={cursor}
        onJump={jump}
        mode={mode}
        header={
          <div className="graph-modes">
            {(
              [
                ['eval', 'Evaluation'],
                ['clock', 'Clock'],
                ['material', 'Material'],
              ] as const
            ).map(([m, label]) => (
              <button key={m} className="graph-mode" aria-pressed={mode === m} onClick={() => setMode(m)}>
                {label}
              </button>
            ))}
          </div>
        }
      />

      {tabs.length > 0 && (
        <div className="review-tabs">
          <Tabs items={tabs.map((t) => ({ id: t.id, label: t.title }))} value={tab} onChange={setTab} />
          <div className="review-tab-body">{ActiveTab && <ActiveTab data={data} ply={cursor} onJump={jump} />}</div>
        </div>
      )}
    </div>
  );
}

function EvalBar({ win, line, orientation }: { win?: number; line?: EngineLine; orientation: 'white' | 'black' }) {
  const w = win ?? 50;
  const mate = line?.mateWhite;
  const cp = line?.cpWhite ?? 0;
  const pawns = useTween(mate !== undefined ? 0 : Math.max(-99, Math.min(99, cp / 100)), 500);
  const whiteAhead = mate !== undefined ? mate > 0 : cp >= 0;
  const label = win === undefined ? '' : mate !== undefined ? `M${Math.abs(mate)}` : Math.abs(cp) >= 50_000 ? '' : Math.abs(pawns).toFixed(1);
  return (
    <div className={`evalbar ${orientation === 'black' ? 'is-flipped' : ''}`} title={`Evaluation ${formatEval(line)}`}>
      <div className="evalbar-white" style={{ transform: `scaleY(${w / 100})` }} />
      <span className={`evalbar-text mono ${whiteAhead ? 'at-white' : 'at-black'}`}>{label}</span>
    </div>
  );
}

function PlayerLine({ data, color, cursor }: { data: ReviewData; color: Color; cursor: number }) {
  const p = color === 'w' ? data.game.white : data.game.black;
  // Clock after this player's latest move up to the cursor.
  let clock: number | undefined;
  for (let i = cursor - 1; i >= 0; i--) {
    const ply = data.plies[i]!;
    if (ply.color === color) {
      clock = ply.clockMs;
      break;
    }
  }
  if (clock === undefined && data.game.timeControl.baseSec && data.plies.some((x) => x.clockMs !== undefined)) clock = data.game.timeControl.baseSec * 1000;
  const balance = data.material?.series[cursor]?.balance ?? 0;
  const lead = color === 'w' ? balance : -balance;
  const toMove = (cursor === 0 ? data.game.initialFen : data.plies[cursor - 1]!.fenAfter).split(' ')[1] === color;
  return (
    <div className="player-line">
      <span className={`side-chip side-${color}`} />
      <span className="player-name">{p.name}</span>
      {p.rating && <span className="mono t-3">{p.rating}</span>}
      {lead > 0 && <span className="mono t-2">+{lead}</span>}
      {clock !== undefined && <span className={`player-clock mono ${toMove ? 'is-active' : ''}`}>{formatClock(clock)}</span>}
    </div>
  );
}

function MovePanel({ data, cursor, status, onReview }: { data: ReviewData; cursor: number; status?: string; onReview?: () => void }) {
  const ply = cursor > 0 ? data.plies[cursor - 1] : undefined;
  const i = cursor - 1;
  const cls = ply ? data.classify?.moves[i] : undefined;
  const facts = ply ? data.explain?.facts[i] : undefined;
  const template = ply ? data.explain?.text[i] : undefined;
  const explanation = useExplanation(data.game.id, ply ? i : undefined, facts, template);
  const before = ply ? data.evals[i] : data.evals[0];
  const after = data.evals[cursor];
  const fenBefore = ply ? ply.fenBefore : data.game.initialFen;

  return (
    <div className="move-panel">
      {status ? (
        <p className="mp-status t-2">{status}</p>
      ) : !data.game.analysedAt && !data.analysing && onReview ? (
        <div className="mp-status">
          <p className="t-2">This game has not been reviewed yet.</p>
          <Button variant="primary" size="sm" onClick={onReview}>
            Review game
          </Button>
        </div>
      ) : null}

      {ply ? (
        <div key={cursor} className="mp-body">
          <div className="mp-head">
            {cls && <ClassGlyph cls={cls.cls} size={20} />}
            <span className="mp-class">{cls ? CLASS_LABEL[cls.cls] : ''}</span>
            <span className="mp-move mono">
              {moveLabel(ply.moveNumber, ply.color)} {ply.san}
            </span>
            {before && after && (
              <span className="mp-eval mono t-2">
                {formatEval(before.lines[0])} <span className="t-3">→</span> {formatEval(after.lines[0])}
              </span>
            )}
          </div>
          {explanation ? (
            <>
              <p className="mp-text selectable">{explanation.text}</p>
              {explanation.model && (
                <p className="mp-note t-3" title="Rephrased by a language model from engine-verified facts, then checked against them">
                  Wording by {explanation.model}, checked against the engine facts
                </p>
              )}
            </>
          ) : (
            !status && <p className="mp-text t-3">Waiting for the engine</p>
          )}
          {data.coach?.moments[i] && (
            <p className="mp-coach selectable">
              <span className="mp-coach-label t-3">Coach</span>
              {data.coach.moments[i]!.text}
            </p>
          )}
          {ply.timeSpentMs !== undefined && <p className="mp-time t-3">Time spent {formatSpent(ply.timeSpentMs)}</p>}
        </div>
      ) : (
        <div className="mp-head">
          <span className="mp-class">Start position</span>
          {data.opening?.opening && <span className="t-3 truncate">{data.opening.opening.name}</span>}
        </div>
      )}

      {before && before.lines.length > 0 && !before.terminal && (
        <div className="mp-lines">
          <p className="mp-lines-title t-3">{ply ? `Engine lines before ${moveLabel(ply.moveNumber, ply.color)} ${ply.san}` : 'Engine lines'}</p>
          {before.lines.slice(0, 3).map((l) => (
            <div key={l.rank} className={`mp-line ${ply && l.pvUci[0] === ply.uci ? 'is-played' : ''}`}>
              <span className="mp-line-eval mono">{formatEval(l)}</span>
              <span className="mp-line-moves mono truncate">{numberedLine(fenBefore, l.pvUci, 9)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Scoresheet({ data, cursor, onJump }: { data: ReviewData; cursor: number; onJump(i: number): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector('.ss-move.is-current')?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);
  const rows: { n: number; w?: number; b?: number }[] = [];
  data.plies.forEach((p, i) => {
    const last = rows[rows.length - 1];
    if (p.color === 'w' || !last || last.n !== p.moveNumber) rows.push({ n: p.moveNumber, [p.color]: i });
    else last.b = i;
  });
  const cell = (i: number | undefined) => {
    if (i === undefined) return [<span key="m" className="ss-move is-empty" />, <span key="g" className="ss-margin" />];
    const p = data.plies[i]!;
    const cls = data.classify?.moves[i]?.cls;
    return [
      <button key="m" className={`ss-move mono ${cursor === i + 1 ? 'is-current' : ''}`} onClick={() => onJump(i + 1)}>
        {p.san}
      </button>,
      <span key="g" className="ss-margin">
        {cls && MARGIN_CLASSES.has(cls) && <ClassGlyph cls={cls} size={14} />}
      </span>,
    ];
  };
  const r = data.game.result;
  return (
    <div className="scoresheet" ref={ref}>
      {rows.map((row) => (
        <div key={`${row.n}-${row.w ?? 'x'}`} className="ss-row">
          <span className="ss-num mono">{row.n}</span>
          {cell(row.w)}
          {cell(row.b)}
        </div>
      ))}
      {r !== '*' && (
        <p className="ss-result t-3">
          <span className="mono">{r === '1/2-1/2' ? '½–½' : r.replace('-', '–')}</span>
          {data.game.termination ? ` · ${data.game.termination}` : ''}
        </p>
      )}
    </div>
  );
}
