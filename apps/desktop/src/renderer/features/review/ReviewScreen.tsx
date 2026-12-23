import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { chessgroundDests } from 'chessops/compat';
import type { Color, EngineEval, EngineLine, MoveClass } from '@margin/core/types';
import type { LiveEvent } from '@shared/ipc';
import { evalWinWhite, formatEval } from '@margin/core/maths/winprob';
import { fenKey, sanOfUci, tryPositionFromFen } from '@margin/core/chess/position';
import { gotoVariation, playMove, stepVariation, variationFen, variationLabels, type Variation, type VariationMove } from '@margin/core/analysis/variation';
import { isError } from '@margin/core/classify/classify';
import { Button, Empty, Kbd, Tabs } from '../../design/components';
import { ClassGlyph } from '../../design/glyphs/ClassGlyph';
import { boardGlyph } from '../../design/glyphs/glyphs';
import { useAnalysis } from '../../analysis/manager';
import { useApp } from '../../lib/appState';
import { formatClock, formatDate, formatSpent, formatTc, moveLabel } from '../../lib/format';
import { numberedLine } from '../../lib/san';
import { keepsEnter } from '../../lib/keepsEnter';
import { play, soundFor } from '../../lib/sound';
import { moveArrow } from '../../lib/arrows';
import { useTween } from '../../lib/useTween';
import { shouldRefresh } from '@margin/app/analysis/outdated';
import { reviewTabs } from '../../plugins/registry';
import { Board } from './Board';
import { PromotionPicker } from './PromotionPicker';
import { useLiveEngine } from '../analysis/hooks';
import { EvalGraph, type GraphMode } from './EvalGraph';
import { RetryMode, type Guide } from './RetryMode';
import { StartCard } from './StartCard';
import { useStart } from './useStart';
import { useThreatText } from './useThreatText';
import { MoveTools } from './MoveTools';
import { stopsAt } from '@margin/core/guide/guide';
import { speakable } from '@margin/core/explain/speak';
import { exportAnnotatedPgn } from './exportPgn';
import { CoachBubble } from './CoachBubble';
import { ideaShapes } from './ideaShapes';
import { WhyBetter, whyLines, whyShapes } from './WhyBetter';
import { balanceOf } from '@margin/core/positional/balance';
import { levelMark } from '@margin/core/level/level';
import { composeBubble, verdictOf } from '@margin/core/explain/bubble';
import { ensureCoach } from '../coach/coach';
import { useReviewData, type ReviewData } from './useReviewData';
import './review.css';

/** Depth the live engine stops at while exploring a line from the game. */
const EXPLORE_DEPTH = 30;
/** Depth at which it can also say why the position is better for one side. */
const WHY_DEPTH = 14;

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
  const [params] = useSearchParams();
  const [cursor, setCursor] = useState(() => Math.max(0, Math.min(N, Number(params.get('ply')) || 0)));
  // A line the user is trying on the board; undefined while following the game.
  const [explore, setExplore] = useState<Variation>();
  const [promo, setPromo] = useState<{ from: string; to: string }>();
  const [flipped, setFlipped] = useState(false);
  const [showBest, setShowBest] = useState(true);
  const [ideaOn, setIdeaOn] = useState(false);
  // "Why is White better?": open or not, and the point drawn on the board.
  const [whyOn, setWhyOn] = useState(false);
  const [whyAt, setWhyAt] = useState(0);
  const [threatOn, setThreatOn] = useState(false);
  const [mode, setMode] = useState<GraphMode>('eval');
  const tabs = reviewTabs().filter((t) => !t.available || t.available(data));
  const [tab, setTab] = useState(tabs[0]?.id ?? 'report');
  const [retry, setRetry] = useState<'mistakes' | 'guide'>();
  const enqueue = useAnalysis((s) => s.enqueue);
  const engineReady = useApp((s) => s.engine?.state === 'ready');
  const queued = useAnalysis((s) => s.queue.includes(game.id));
  const failed = useAnalysis((s) => s.errors[game.id]);
  // Games reviewed before the coach existed, or after a persona change, get a story on open.
  const preset = useApp((s) => s.settings?.enginePreset);
  const refresh = !!preset && shouldRefresh(game, data.outdated, preset);
  useEffect(() => {
    if (data.complete && !refresh) void ensureCoach(game.id);
  }, [data.complete, refresh, game.id]);
  const progress = useAnalysis((s) => (s.currentId === game.id ? s.progress : undefined));

  // Start the review when an unreviewed game is opened, and bring an old one up to date.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || (game.analysedAt && !refresh) || !engineReady || data.analysing || queued) return;
    started.current = true;
    enqueue([game.id], { front: true });
  }, [game.analysedAt, game.id, refresh, engineReady, data.analysing, queued, enqueue]);

  const { start, saveMoment } = useStart(data);
  const tryFirst = useApp((s) => s.settings?.tryFirst ?? true);
  const guide = useMemo<Guide | undefined>(
    () => start && { finer: start.finer, tryFirst, takeaway: start.takeaway, rest: start.rest, onMoment: saveMoment },
    [start, tryFirst, saveMoment],
  );
  const canGuide = !!start?.moments.length;
  // A review being redone ends what was going through the old one.
  useEffect(() => {
    if (!data.complete) setRetry(undefined);
  }, [data.complete]);

  const baseOrientation: Color = game.myColor ?? 'w';
  const orientation: 'white' | 'black' = (baseOrientation === 'w') !== flipped ? 'white' : 'black';
  const mine = game.myColor;
  const errorPlies = useMemo(
    () => (data.classify?.moves ?? []).map((m, i) => (isError(m.cls) && (!mine || plies[i]!.color === mine) ? i : -1)).filter((i) => i >= 0),
    [data.classify, mine, plies],
  );

  const jump = useCallback(
    (i: number) => {
      setExplore(undefined);
      setPromo(undefined);
      setCursor(Math.max(0, Math.min(N, i)));
    },
    [N],
  );
  const nextError = useCallback(
    (dir: 1 | -1) => {
      const target = dir === 1 ? errorPlies.find((p) => p + 1 > cursor) : [...errorPlies].reverse().find((p) => p + 1 < cursor);
      if (target !== undefined) jump(target + 1);
    },
    [errorPlies, cursor, jump],
  );

  const stopAt = useApp((s) => s.settings?.stopAt ?? 'key');
  const keyPlies = useMemo(
    () => stopsAt(stopAt, data.classify?.moves ?? [], plies.map((p) => p.color), (data.keyMoments?.moments ?? []).map((m) => m.ply), mine),
    [stopAt, data.classify, data.keyMoments, plies, mine],
  );
  const nextKey = keyPlies.find((p) => p + 1 > cursor);
  const goNextKey = useCallback(() => {
    if (nextKey !== undefined) jump(nextKey + 1);
  }, [nextKey, jump]);
  // Each move starts with its idea hidden.
  useEffect(() => setIdeaOn(false), [cursor]);
  useEffect(() => {
    if (retry) setExplore(undefined);
  }, [retry]);

  const ply = cursor > 0 ? plies[cursor - 1] : undefined;
  const cls = ply ? data.classify?.moves[cursor - 1] : undefined;
  const fen = ply ? ply.fenAfter : game.initialFen;
  const before = cursor > 0 ? data.evals[cursor - 1] : undefined;

  // The board: the game position, or the line being explored from it.
  const boardFen = variationFen(explore, fen);
  const varMove = explore && explore.at > 0 ? explore.moves[explore.at - 1] : undefined;
  const boardPos = useMemo(() => tryPositionFromFen(boardFen), [boardFen]);
  const turn: 'white' | 'black' = boardFen.split(' ')[1] === 'b' ? 'black' : 'white';
  const engineOn = !!explore && engineReady;
  const live = useLiveEngine(boardFen, engineOn, 1, EXPLORE_DEPTH);
  const liveNow = live && live.fen === boardFen ? live : undefined;
  // Deepest live line seen per position, so a variation move can be compared with the position before it.
  const seen = useRef(new Map<string, { line: EngineLine; depth: number }>());
  useEffect(() => {
    if (!live?.lines[0]) return;
    const k = fenKey(live.fen);
    const prev = seen.current.get(k);
    if (!prev || live.depth >= prev.depth) seen.current.set(k, { line: live.lines[0], depth: live.depth });
  }, [live]);

  const soundOn = useApp((s) => s.settings?.sound ?? true);
  const lastCursor = useRef(cursor);
  useEffect(() => {
    if (cursor === lastCursor.current) return;
    lastCursor.current = cursor;
    if (!soundOn || cursor === 0) return;
    play(soundFor(plies[cursor - 1]!, cursor === N, game.result !== '*'));
  }, [cursor, soundOn, plies, N, game.result]);
  const lastVarKey = useRef('');
  useEffect(() => {
    const key = varMove ? `${explore!.fromPly}:${explore!.at}:${varMove.uci}` : '';
    const prev = lastVarKey.current;
    lastVarKey.current = key;
    if (!varMove || !soundOn || key === prev) return;
    play(varMove.mate ? 'end' : varMove.check ? 'check' : varMove.san.startsWith('O-O') ? 'castle' : varMove.capture ? 'capture' : 'move');
  }, [varMove, explore, soundOn]);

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
      if (piece?.role === 'pawn' && (to[1] === '8' || to[1] === '1')) setPromo({ from, to });
      else tryMove(`${from}${to}`);
    },
    [boardPos, tryMove],
  );
  const movable = useMemo(() => {
    if (!boardPos || boardPos.isEnd() || promo) return undefined;
    return { color: turn, dests: chessgroundDests(boardPos) as Map<Key, Key[]>, onMove: onBoardMove };
  }, [boardPos, turn, onBoardMove, promo]);

  const openInAnalysis = useCallback(() => {
    const line = explore ? `&line=${explore.moves.map((m) => m.uci).join(',')}&at=${explore.at}` : '';
    navigate(`/analysis?game=${encodeURIComponent(game.id)}&ply=${explore ? explore.fromPly : cursor}${line}`);
  }, [explore, cursor, game.id, navigate]);

  useEffect(() => {
    if (retry) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      if (k === 'w' || k === 'x') {
        (k === 'w' ? setWhyOn : setThreatOn)((s) => !s);
        e.preventDefault();
        return;
      }
      if (explore) {
        // Inside a variation the arrows walk the variation; Esc returns to the game.
        if (k === 'ArrowLeft') setExplore(stepVariation(explore, -1));
        else if (k === 'ArrowRight') setExplore(stepVariation(explore, 1));
        else if (k === 'Escape') setExplore(undefined);
        else if (k === ' ') {
          const best = liveNow?.lines[0]?.pvUci[0];
          if (best) tryMove(best);
        } else if (k === 'f') setFlipped((f) => !f);
        else if (k === 'b') setShowBest((s) => !s);
        else if (k === 'a') openInAnalysis();
        else if (['ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', 'n', 'p', 'i', 'r'].includes(k)) setExplore(undefined);
        if (['ArrowLeft', 'ArrowRight', 'Escape', ' ', 'f', 'b', 'a'].includes(k)) {
          e.preventDefault();
          return;
        }
      }
      if (k === 'ArrowLeft') jump(cursor - 1);
      else if (k === 'ArrowRight') jump(cursor + 1);
      else if (k === 'ArrowUp' || k === 'Home') jump(0);
      else if (k === 'ArrowDown' || k === 'End') jump(N);
      else if (k === 'f') setFlipped((f) => !f);
      else if (k === 'b') setShowBest((s) => !s);
      else if (k === 'i') setIdeaOn((s) => !s);
      else if (k === 'Enter') {
        // A button reached by keyboard keeps its own Enter; one that was clicked doesn't.
        if (keepsEnter(t)) return;
        if (cursor === 0 && canGuide) setRetry('guide');
        else goNextKey();
      }
      else if (k === 'n') nextError(1);
      else if (k === 'p') nextError(-1);
      else if (k === 'r' && errorPlies.length && data.complete) setRetry('mistakes');
      else if (k === 'a') openInAnalysis();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cursor, N, jump, nextError, retry, errorPlies.length, data.complete, goNextKey, explore, liveNow, tryMove, openInAnalysis, canGuide]);

  const facts = ply ? data.explain?.facts[cursor - 1] : undefined;
  const idea = useMemo(() => (ply && facts ? ideaShapes(facts, ply, before, data.evals[cursor], orientation) : []), [ply, facts, before, data.evals, cursor, orientation]);
  const reader = game.myColor === 'w' ? 'white' : game.myColor === 'b' ? 'black' : undefined;
  const known = explore ? undefined : data.evals[cursor];
  const balance = useMemo(() => {
    const ev = known ?? (liveNow && liveNow.depth >= WHY_DEPTH ? ({ lines: liveNow.lines, terminal: liveNow.terminal } as EngineEval) : undefined);
    return balanceOf(boardFen, ev, reader);
  }, [boardFen, known, liveNow, reader]);
  useEffect(() => setWhyAt(0), [boardFen]);
  const threat = useThreatText(boardFen, threatOn && engineReady, reader);
  const shapes = useMemo<DrawShape[]>(() => {
    const out: DrawShape[] = [];
    if (threatOn && typeof threat === 'object') {
      if (threat.uci) return [moveArrow(threat.uci, orientation, 'threat')];
    } else if (whyOn && balance) {
      const pointed = whyShapes(whyLines(balance)[whyAt], orientation, reader);
      if (pointed.length) return pointed;
    }
    if (explore) {
      const best = liveNow?.lines[0]?.pvUci[0];
      if (showBest && best) out.push(moveArrow(best, orientation));
      return out;
    }
    if (!ply) return out;
    if (ideaOn && idea.length) {
      out.push(...idea);
      if (cls) out.push({ orig: ply.uci.slice(2, 4) as Key, customSvg: { html: boardGlyph(cls.cls) } });
      return out;
    }
    const best = before?.lines[0]?.pvUci[0];
    if (showBest && best && cls && !cls.isTopMove && cls.cls !== 'book' && cls.cls !== 'forced' && best !== ply.uci) {
      out.push(moveArrow(best, orientation));
    }
    if (cls) out.push({ orig: ply.uci.slice(2, 4) as Key, customSvg: { html: boardGlyph(cls.cls) } });
    return out;
  }, [explore, liveNow, ply, before, cls, showBest, orientation, ideaOn, idea, whyOn, whyAt, balance, reader, threatOn, threat]);

  // Hold the bar where it was while the engine starts on a new variation position.
  const barWin = useRef<number | undefined>(undefined);
  const liveWin = liveNow?.lines[0] ? evalWinWhite({ lines: liveNow.lines } as never) : liveNow?.terminal === 'checkmate' ? (turn === 'white' ? 0 : 100) : undefined;
  const win = explore ? (liveWin ?? barWin.current) : data.winsWhite[cursor];
  barWin.current = win;

  if (retry && data.classify && (retry === 'mistakes' || canGuide)) {
    return (
      <div className="review">
        <RetryMode
          key={retry}
          data={data}
          plyIndices={retry === 'guide' ? start!.moments : errorPlies}
          guide={retry === 'guide' ? guide : undefined}
          orientation={orientation}
          onExit={(at) => {
            setRetry(undefined);
            if (at !== undefined) jump(at);
          }}
        />
      </div>
    );
  }

  const why = balance && <WhyBetter balance={balance} open={whyOn} at={whyAt} threat={engineReady ? { open: threatOn, value: threat, onToggle: () => setThreatOn((s) => !s) } : undefined} onToggle={() => setWhyOn((s) => !s)} onPoint={setWhyAt} />;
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
            <Button variant="quiet" onClick={() => setRetry('mistakes')}>
              Retry mistakes <Kbd>r</Kbd>
            </Button>
          )}
          {data.complete && (
            <Button variant="quiet" onClick={() => void exportAnnotatedPgn(data)}>
              Export PGN
            </Button>
          )}
          <Button variant="quiet" onClick={openInAnalysis} title="Open this position, with any line you are trying, on the analysis board (a)">
            Open in analysis board
          </Button>
          {game.url && (
            <Button variant="quiet" onClick={() => void window.margin.app.openExternal(game.url!)}>
              chess.com
            </Button>
          )}
        </div>
      </header>

      <div className="review-top">
        <EvalBar win={win} line={explore ? liveNow?.lines[0] : data.evals[cursor]?.lines[0]} orientation={orientation} />
        <div className={`board-col ${explore ? 'is-exploring' : ''}`}>
          <PlayerLine data={data} color={orientation === 'white' ? 'b' : 'w'} cursor={cursor} exploring={!!explore} />
          <div className="review-board">
            <Board
              fen={boardFen}
              orientation={orientation}
              lastMove={varMove ? [varMove.uci.slice(0, 2), varMove.uci.slice(2, 4)] : !explore && ply ? [ply.uci.slice(0, 2), ply.uci.slice(2, 4)] : undefined}
              check={explore ? !!varMove?.check : ply?.isCheck}
              shapes={shapes}
              movable={movable}
            />
            {promo && (
              <PromotionPicker
                color={turn}
                onPick={(r) => {
                  tryMove(`${promo.from}${promo.to}${r}`);
                  setPromo(undefined);
                }}
                onCancel={() => setPromo(undefined)}
              />
            )}
          </div>
          <PlayerLine data={data} color={orientation === 'white' ? 'w' : 'b'} cursor={cursor} exploring={!!explore} />
        </div>
        <div className="side">
          {explore ? (
            <ExplorePanel
              variation={explore}
              fen={boardFen}
              live={liveNow}
              engineReady={engineReady}
              before={(explore.at === 1 ? data.evals[explore.fromPly]?.lines[0] : undefined) ?? deepLine(seen.current.get(fenKey(varMove!.fenBefore)))}
              onGoto={(n) => setExplore(gotoVariation(explore, n))}
              onLeave={() => setExplore(undefined)}
              why={why}
            />
          ) : (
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
            why={why}
            orientation={orientation}
            start={data.complete && start ? <StartCard data={data} start={start} onGuide={() => setRetry('guide')} onJump={jump} /> : undefined}
            onReview={engineReady && !data.analysing && !queued ? () => enqueue([game.id], { front: true }) : undefined}
            actions={{
              ideaOn,
              canShowIdea: idea.length > 0,
              onIdea: () => setIdeaOn((s) => !s),
              bestOn: showBest,
              onBest: () => setShowBest((s) => !s),
              onNext: data.complete && nextKey !== undefined ? goNextKey : undefined,
              onRetry:
                data.complete && cls && isError(cls.cls) && ply && (!game.myColor || ply.color === game.myColor) && errorPlies.length ? () => setRetry('mistakes') : undefined,
            }}
          />
          )}
          <Scoresheet data={data} cursor={cursor} branched={!!explore} onJump={jump} />
          <div className="side-keys t-3">
            {explore ? (
              <>
                <span>
                  <Kbd>←</Kbd> <Kbd>→</Kbd> line
                </span>
                <span>
                  <Kbd>space</Kbd> play best
                </span>
                <span>
                  <Kbd>b</Kbd> best move
                </span>
                <span>
                  <Kbd>f</Kbd> flip
                </span>
                <span>
                  <Kbd>esc</Kbd> back to game
                </span>
              </>
            ) : (
              <>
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
                <span>
                  <Kbd>i</Kbd> idea
                </span>
                <span>
                  <Kbd>w</Kbd> why <Kbd>x</Kbd> threat
                </span>
                <span>
                  <Kbd>⏎</Kbd> next key moment
                </span>
              </>
            )}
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

function PlayerLine({ data, color, cursor, exploring }: { data: ReviewData; color: Color; cursor: number; exploring?: boolean }) {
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
      {/* Clocks and material belong to the game, not to a line being tried. */}
      {!exploring && lead > 0 && <span className="mono t-2">+{lead}</span>}
      {!exploring && clock !== undefined && <span className={`player-clock mono ${toMove ? 'is-active' : ''}`}>{formatClock(clock)}</span>}
    </div>
  );
}

interface PanelActions {
  ideaOn: boolean;
  canShowIdea: boolean;
  onIdea(): void;
  bestOn: boolean;
  onBest(): void;
  onNext?: () => void;
  onRetry?: () => void;
}

function MovePanel({ data, cursor, status, why, orientation, start, onReview, actions }: { data: ReviewData; cursor: number; status?: string; why?: ReactNode; orientation: 'white' | 'black'; start?: ReactNode; onReview?: () => void; actions: PanelActions }) {
  const ply = cursor > 0 ? data.plies[cursor - 1] : undefined;
  const i = cursor - 1;
  const cls = ply ? data.classify?.moves[i] : undefined;
  const facts = ply ? data.explain?.facts[i] : undefined;
  const before = ply ? data.evals[i] : data.evals[0];
  const fenBefore = ply ? ply.fenBefore : data.game.initialFen;
  const persona = useApp((s) => s.settings?.coachPersona);
  const bubble = useMemo(() => {
    if (!ply || !facts) return undefined;
    const me = data.game.myColor;
    const perspective = !me ? 'neutral' : ply.color === me ? 'you' : 'opponent';
    const b = composeBubble(facts, { perspective, persona: persona && persona !== 'off' ? persona : 'warm', lastBook: data.opening?.lastBookPly === i });
    // The coach's validated words for this move take the place of the template sentence.
    const coach = data.coach?.moments[i]?.text ?? data.coach?.bubbles?.[i];
    return coach ? { ...b, sentence: coach } : b;
  }, [ply, facts, data.game.myColor, data.opening?.lastBookPly, data.coach, i, persona]);
  const err = !!cls && isError(cls.cls);
  const short = useApp((s) => s.settings?.notes === 'short');
  const aloud = useApp((s) => s.settings?.readAloud ?? false);
  const spoken = bubble && `${bubble.headline}. ${bubble.sentence}`;
  useEffect(() => {
    if (!aloud || !spoken) return;
    // A moment's pause, so stepping quickly through moves stays quiet.
    const t = setTimeout(() => window.speechSynthesis.speak(new SpeechSynthesisUtterance(speakable(spoken))), 350);
    return () => {
      clearTimeout(t);
      window.speechSynthesis.cancel();
    };
  }, [aloud, spoken]);

  const buttons = (
    <>
      {actions.canShowIdea && (
        <Button size="sm" aria-pressed={actions.ideaOn} onClick={actions.onIdea} title="Draw the idea on the board (i)">
          {actions.ideaOn ? 'Hide idea' : 'Show idea'}
        </Button>
      )}
      {ply && err && (
        <Button size="sm" aria-pressed={actions.bestOn} onClick={actions.onBest} title="Show the best move (b)">
          Best
        </Button>
      )}
      {actions.onRetry && (
        <Button size="sm" onClick={actions.onRetry} title="Retry your mistakes (r)">
          Retry
        </Button>
      )}
      {actions.onNext && (
        <Button size="sm" variant="primary" onClick={actions.onNext} title="Next key moment (Enter)">
          Next
        </Button>
      )}
    </>
  );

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
          {bubble && cls ? (
            <CoachBubble cls={cls.cls} headline={bubble.headline} evalText={bubble.evalText} note={short ? undefined : bubble.note} tip={short ? undefined : bubble.tip} actions={buttons}>
              {bubble.sentence}
            </CoachBubble>
          ) : cls ? (
            <CoachBubble cls={cls.cls} headline={verdictOf(ply.san, cls.cls)} evalText={data.evals[cursor] && formatEval(data.evals[cursor]!.lines[0])} actions={buttons}>
              Working out why
            </CoachBubble>
          ) : (
            !status && <p className="mp-text t-3">Waiting for the engine</p>
          )}
          <div className="mp-foot">
            {ply.timeSpentMs !== undefined && <p className="mp-time t-3">Time spent {formatSpent(ply.timeSpentMs)}</p>}
            {bubble && cls && <MoveTools key={i} data={data} index={i} bubble={bubble} orientation={orientation} />}
          </div>
        </div>
      ) : (
        start ??
        (data.game.analysedAt && (
          <CoachBubble headline={data.opening?.opening?.name ?? 'Start position'} actions={buttons}>
            {data.coach?.story[0]?.text ?? 'Let’s go through the game. Next takes you from one key moment to the next.'}
          </CoachBubble>
        ))
      )}

      {(ply || !start) && why}

      {(ply || !start) && before && before.lines.length > 0 && !before.terminal && (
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

/** Beside a move: its grade when it stands out, else a quiet mark for a finer point or a good find. */
function MoveMark({ cls, mark }: { cls?: MoveClass; mark?: 'finer' | 'credit' }) {
  if (cls && MARGIN_CLASSES.has(cls)) return <ClassGlyph cls={cls} size={14} />;
  if (!mark) return null;
  const label = mark === 'finer' ? 'Finer point' : 'Good find for your level';
  return <span className={`ss-mark is-${mark}`} role="img" aria-label={label} title={label} />;
}

function Scoresheet({ data, cursor, branched, onJump }: { data: ReviewData; cursor: number; branched?: boolean; onJump(i: number): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const checking = useAnalysis((s) => (s.currentId === data.game.id ? s.checking : undefined));
  useEffect(() => {
    ref.current?.querySelector('.ss-move.is-current, .ss-move.is-branch')?.scrollIntoView({ block: 'nearest' });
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
      <button key="m" className={`ss-move mono ${cursor === i + 1 ? (branched ? 'is-branch' : 'is-current') : ''}`} onClick={() => onJump(i + 1)}>
        {p.san}
      </button>,
      <span key="g" className="ss-margin">
        {checking?.has(i) ? (
          <span className="ss-checking" role="img" aria-label="Still being checked" title="Still being checked" />
        ) : (
          <MoveMark cls={cls} mark={levelMark(data.classify?.moves[i], p.color, data.game.myColor)} />
        )}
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

/** Engine depth a line must reach before Margin states facts about a variation move. */
const FACT_DEPTH = 14;

/** The move panel while the user tries a line that was not played. Only engine facts, no coach. */
function ExplorePanel({
  variation,
  fen,
  live,
  engineReady,
  before,
  onGoto,
  onLeave,
  why,
}: {
  variation: Variation;
  fen: string;
  live?: LiveEvent;
  engineReady: boolean;
  before?: EngineLine;
  onGoto(n: number): void;
  onLeave(): void;
  why?: ReactNode;
}) {
  const labels = variationLabels(variation);
  const mv = variation.moves[variation.at - 1]!;
  const after = live?.lines[0];
  const terminal = mv.mate ? 'checkmate' : live?.terminal;
  return (
    <div className="move-panel xp">
      <div className="xp-head">
        <p className="xp-title">
          Exploring <span className="t-3">· not played in the game</span>
        </p>
        <Button size="sm" onClick={onLeave} title="Back to the game (Esc)">
          Back to game
        </Button>
      </div>
      <p className="xp-line">
        {variation.moves.map((m, i) => (
          <button key={i} className={`xp-move mono ${i + 1 === variation.at ? 'is-current' : ''}`} onClick={() => onGoto(i + 1)}>
            {labels[i] && <span className="xp-num">{labels[i]}</span>}
            {m.san}
          </button>
        ))}
      </p>
      <p className="xp-fact t-2">{exploreFact(mv, before, live, terminal)}</p>
      {why}
      <div className="mp-lines">
        <p className="mp-lines-title t-3">{terminal ? 'Engine' : `Best line${live ? ` · depth ${live.depth}` : ''}`}</p>
        {terminal ? (
          <p className="t-2 xp-empty">{terminal === 'checkmate' ? 'Checkmate' : terminal === 'stalemate' ? 'Stalemate' : 'Draw by insufficient material'}</p>
        ) : after ? (
          <div className="mp-line">
            <span className="mp-line-eval mono">{formatEval(after)}</span>
            <span className="mp-line-moves mono truncate">{numberedLine(fen, after.pvUci, 9)}</span>
          </div>
        ) : (
          <p className="t-3 xp-empty">{engineReady ? 'Thinking' : 'Stockfish is not ready'}</p>
        )}
      </div>
    </div>
  );
}

/** One sentence of engine facts about the variation move on the board. */
function exploreFact(mv: VariationMove, before: EngineLine | undefined, live: LiveEvent | undefined, terminal: string | undefined): string {
  const parts = mv.fenBefore.split(' ');
  const name = `${parts[5] ?? '1'}${parts[1] === 'w' ? '.' : '…'} ${mv.san}`;
  if (terminal === 'checkmate') return `${name} is checkmate.`;
  if (terminal === 'stalemate') return `${name} is stalemate.`;
  const out: string[] = [];
  const after = live && live.depth >= FACT_DEPTH ? live.lines[0] : undefined;
  if (before && after) {
    const [b, a] = [formatEval(before), formatEval(after)];
    out.push(b === a ? `After ${name} the evaluation stays at ${a}.` : `After ${name} the evaluation goes from ${b} to ${a}.`);
  }
  const best = before?.pvUci[0];
  if (best) {
    const bestSan = sanOfUci(mv.fenBefore, best);
    if (best === mv.uci) out.push(`${mv.san} is the engine’s top move here.`);
    else if (bestSan) out.push(`The engine’s top move here was ${bestSan}.`);
  }
  return out.length ? out.join(' ') : `${name}. Stockfish is checking the position.`;
}

function deepLine(x: { line: EngineLine; depth: number } | undefined): EngineLine | undefined {
  return x && x.depth >= FACT_DEPTH ? x.line : undefined;
}
