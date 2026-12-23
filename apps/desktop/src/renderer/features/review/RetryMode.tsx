import { useEffect, useMemo, useRef, useState } from 'react';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { chessgroundDests } from 'chessops/compat';
import type { EngineEval, MoveClass } from '@margin/core/types';
import { ENGINE_PRESETS } from '@margin/core/types';
import { attemptAt, searchAttempt } from '@margin/core/classify/judge';
import { fenOf, legalMoveFromUci, positionFromFen } from '@margin/core/chess/position';
import type { EvalPosition } from '@margin/core/engine/requests';
import { composeBubble } from '@margin/core/explain/bubble';
import type { Takeaway } from '@margin/core/guide/guide';
import { pieceCount } from '@margin/core/net/tablebase';
import { formatEval } from '@margin/core/maths/winprob';
import { BECAUSE, type Because } from '@margin/core/trainer/puzzles';
import type { MomentResult } from '@margin/app/review/moment';
import { Button, Kbd } from '../../design/components';
import { ClassGlyph } from '../../design/glyphs/ClassGlyph';
import { CLASS_LABEL, boardGlyph } from '../../design/glyphs/glyphs';
import { evaluatePositions } from '../../engine/nativeProvider';
import { probeTablebaseCached } from '../../analysis/tablebase';
import { moveLabel } from '../../lib/format';
import { useApp } from '../../lib/appState';
import { keepsEnter } from '../../lib/keepsEnter';
import { play } from '../../lib/sound';
import { moveArrow } from '../../lib/arrows';
import { Board } from './Board';
import { CoachBubble } from './CoachBubble';
import { PromotionPicker } from './PromotionPicker';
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
  /** Saves how a moment went; resolves to whether the position will come back in Tactics. */
  onMoment(ply: number, r: MomentResult): Promise<boolean>;
}

/**
 * "Find the better move" at each of your errors. An attempt is judged exactly
 * as the review judges the game's moves: right when it rates Excellent or better.
 */
export function RetryMode({
  data,
  plyIndices,
  orientation,
  guide,
  onExit,
}: {
  data: ReviewData;
  plyIndices: number[];
  orientation: 'white' | 'black';
  guide?: Guide;
  /** `ply` when the player asked to see that position in the game. */
  onExit(ply?: number): void;
}) {
  const first: Verdict = guide && !guide.tryFirst ? { kind: 'solution' } : { kind: 'idle' };
  const [k, setK] = useState(0);
  const [verdict, setVerdict] = useState<Verdict>(first);
  const [solved, setSolved] = useState<Set<number>>(new Set());
  const [because, setBecause] = useState<Because>();
  const [finished, setFinished] = useState(false);
  const [coming, setComing] = useState(0);
  const plyIndex = plyIndices[k]!;
  const ply = data.plies[plyIndex]!;
  const before = data.evals[plyIndex]!;
  const best = before.lines[0];

  const pos = useMemo(() => positionFromFen(ply.fenBefore), [ply.fenBefore]);
  const [attemptFen, setAttemptFen] = useState<string>();
  const [attemptMove, setAttemptMove] = useState<[string, string]>();
  const [promo, setPromo] = useState<{ from: string; to: string }>();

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
    setAttemptFen(undefined);
    setAttemptMove(undefined);
    setPromo(undefined);
  };
  const finish = async () => {
    await leave();
    setFinished(true);
  };
  const exit = async (at?: number) => {
    await leave();
    onExit(at);
  };

  const soundOn = useApp((s) => s.settings?.sound ?? true);
  const judge = async (uci: string) => {
    const attempt = attemptAt(data, plyIndex, uci);
    if (!attempt) return;
    const { san } = attempt;
    if (soundOn) play(san.includes('x') ? 'capture' : san.startsWith('O-O') ? 'castle' : san.includes('+') ? 'check' : 'move');
    setAttemptFen(attempt.fen);
    setAttemptMove([attempt.uci.slice(0, 2), attempt.uci.slice(2, 4)]);
    setVerdict({ kind: 'checking', san });
    const mine = moment.current;
    try {
      const status = await window.margin.engine.status();
      const settings = await window.margin.settings.get();
      const search = async (p: EvalPosition) =>
        (await evaluatePositions([p], { limits: { nodes: p.only ? ENGINE_PRESETS[settings.enginePreset].duel : ENGINE_PRESETS[settings.enginePreset].nodes }, multipv: 3, version: status.version ?? 'unknown', exact: true }))[0]!;
      const exact = data.tablebase?.probes[plyIndex];
      const { verdict: c, after } = await searchAttempt(
        { ...data, evals: data.evals as EngineEval[], moves: data.classify!.moves, level: settings.level },
        plyIndex,
        attempt,
        search,
        { before: exact, after: exact && pieceCount(attempt.fen) <= 7 ? await probeTablebaseCached(attempt.fen) : undefined },
      );
      // Moved on while it was being checked: the result belongs to a position that's gone.
      if (moment.current !== mine) return;
      if (!c.correct) mine.missed = true;
      else if (!guide || !mine.missed) setSolved((s) => new Set(s).add(plyIndex));
      if (soundOn) play(c.correct ? 'correct' : 'wrong');
      setVerdict({ kind: 'result', san, uci: attempt.uci, cls: c.cls, evalText: formatEval(after.lines[0]), correct: c.correct });
    } catch (e) {
      if (moment.current !== mine) return;
      setVerdict({ kind: 'error', message: (e as Error).message });
    }
  };

  const showSolution = () => {
    if (!best?.pvUci[0]) return;
    const m = legalMoveFromUci(pos, best.pvUci[0]);
    if (!m) return;
    const after = pos.clone();
    after.play(m);
    setAttemptFen(fenOf(after));
    setAttemptMove([best.pvUci[0].slice(0, 2), best.pvUci[0].slice(2, 4)]);
    setVerdict({ kind: 'solution' });
    if (soundOn) play('move');
  };
  const tryAgain = () => {
    setAttemptFen(undefined);
    setAttemptMove(undefined);
    setVerdict({ kind: 'idle' });
  };

  const fen = attemptFen ?? ply.fenBefore;
  const turn = pos.turn;
  const canMove = verdict.kind === 'idle' || (verdict.kind === 'result' && !verdict.correct) || verdict.kind === 'error';
  const movable = useMemo(
    () =>
      canMove && !attemptFen && !promo
        ? {
            color: turn,
            dests: chessgroundDests(pos) as Map<Key, Key[]>,
            onMove: (o: Key, d: Key) => {
              const piece = pos.board.get(parseSq(o));
              if (piece?.role === 'pawn' && (d[1] === '8' || d[1] === '1')) setPromo({ from: o, to: d });
              else void judge(`${o}${d}`);
            },
          }
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canMove, attemptFen, promo, pos, turn],
  );

  const shapes: DrawShape[] = [];
  if (verdict.kind === 'result' && attemptMove) shapes.push({ orig: attemptMove[1] as Key, customSvg: { html: boardGlyph(verdict.cls) } });
  if (verdict.kind === 'solution' && best?.pvUci[0]) shapes.push(moveArrow(best.pvUci[0], orientation));

  const played = data.classify!.moves[plyIndex]!;
  const facts = data.explain?.facts[plyIndex];
  const persona = useApp((s) => s.settings?.coachPersona);
  const bubble = useMemo(() => {
    const me = data.game.myColor;
    return facts && composeBubble(facts, { perspective: !me ? 'neutral' : ply.color === me ? 'you' : 'opponent', persona: persona && persona !== 'off' ? persona : 'warm' });
  }, [facts, data.game.myColor, ply.color, persona]);
  const wrong = (verdict.kind === 'result' && !verdict.correct) || verdict.kind === 'error';
  const last = k >= plyIndices.length - 1;
  const next = () => void (!last ? reset(k + 1) : guide ? finish() : exit());

  const keys = useRef<(k: string) => boolean>(() => false);
  keys.current = (key) => {
    if (key === 'Escape') void exit();
    else if (finished) {
      if (key === 'Enter') void exit(plyIndices[0]! + 1);
      else return false;
    } else if (key === 'Enter' && done) next();
    else if ((key === 'Enter' || key === 't') && wrong) tryAgain();
    else if (key === 's' && !done && verdict.kind !== 'checking') showSolution();
    else if (guide && done && /^[1-4]$/.test(key)) setBecause((b) => (b === BECAUSE[Number(key) - 1]!.id ? undefined : BECAUSE[Number(key) - 1]!.id));
    else return false;
    return true;
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      // Enter presses a button reached by keyboard; after a click it still means "go on".
      if (e.key === 'Enter' && keepsEnter(t)) return;
      if (keys.current(e.key)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (finished && guide) return <Finish data={data} guide={guide} plies={plyIndices} found={solved.size} coming={coming} onExit={(at) => void exit(at)} />;

  return (
    <div className="retry">
      <header className="review-head">
        <div className="review-title">
          <h1 className="serif review-players">{!guide ? 'Find the better move' : guide.finer ? 'Finer points' : 'Your key moments'}</h1>
          <p className="review-meta t-3">
            {guide ? 'Moment' : 'Position'} {k + 1} of {plyIndices.length}
            {guide && !guide.tryFirst ? '' : ` · ${solved.size} ${guide ? 'found' : 'solved'}`}
          </p>
        </div>
        <div className="review-actions">
          <Button variant="quiet" onClick={() => void exit()}>
            Back to review <Kbd>esc</Kbd>
          </Button>
        </div>
      </header>
      <div className="review-top retry-top">
        <span />
        <div className="board-col">
          <div className="player-line t-2">
            {turn === 'white' ? 'White' : 'Black'} to move · {moveLabel(ply.moveNumber, ply.color)}
          </div>
          <div className="review-board">
            <Board fen={fen} orientation={orientation} lastMove={attemptMove} shapes={shapes} movable={movable} />
            {promo && (
              <PromotionPicker
                color={turn}
                onPick={(r) => {
                  setPromo(undefined);
                  void judge(`${promo.from}${promo.to}${r}`);
                }}
                onCancel={() => setPromo(undefined)}
              />
            )}
          </div>
        </div>
        <div className="side retry-side">
          <div className="move-panel">
            {!done && (
              <>
                <div className="mp-head">
                  {!guide?.finer && <ClassGlyph cls={played.cls} size={20} />}
                  <span className="mp-class">In the game</span>
                  <span className="mp-move mono">
                    {moveLabel(ply.moveNumber, ply.color)} {ply.san}
                  </span>
                </div>
                <p className="mp-text">
                  {guide?.finer
                    ? `${ply.san} was fine for your level, and there was something better.`
                    : `${ply.san} was ${CLASS_LABEL[played.cls].toLowerCase() === 'miss' ? 'a miss' : `${/^[aeiou]/i.test(CLASS_LABEL[played.cls]) ? 'an' : 'a'} ${CLASS_LABEL[played.cls].toLowerCase()}`}.`}{' '}
                  Play the move you would choose instead.
                </p>
              </>
            )}
            <div aria-live="polite">
              <RetryVerdict verdict={verdict} bestSan={facts?.bestSan} bestEval={formatEval(best)} />
            </div>
            {done && bubble && (
              <CoachBubble cls={guide?.finer ? undefined : played.cls} headline={bubble.headline} evalText={bubble.evalText} note={bubble.note} tip={bubble.tip}>
                {bubble.sentence}
              </CoachBubble>
            )}
            {guide && done && ply.color === data.game.myColor && (
              <div className="because" role="group" aria-label="What happened here? Optional.">
                <p className="t-2">What happened here?</p>
                <div className="because-row">
                  {BECAUSE.map((b, i) => (
                    <Button key={b.id} size="sm" aria-pressed={because === b.id} onClick={() => setBecause(because === b.id ? undefined : b.id)} title={`${b.label} (${i + 1})`}>
                      {b.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <div className="retry-actions">
              {wrong && (
                <Button size="sm" onClick={tryAgain}>
                  Try again
                </Button>
              )}
              {!done && (
                <Button size="sm" variant="quiet" disabled={verdict.kind === 'checking'} onClick={showSolution}>
                  {guide ? 'Just show me' : 'Show the answer'} <Kbd>s</Kbd>
                </Button>
              )}
              <span className="retry-nav">
                <Button size="sm" variant="quiet" disabled={k === 0} onClick={() => void reset(k - 1)}>
                  Previous
                </Button>
                <Button size="sm" variant={done ? 'primary' : 'default'} disabled={last && !guide} onClick={next}>
                  {!guide ? 'Next position' : last ? 'Finish' : 'Next moment'}
                </Button>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** What the guided review leaves you with: one habit, and what happens to the positions. */
function Finish({ data, guide, plies, found, coming, onExit }: { data: ReviewData; guide: Guide; plies: number[]; found: number; coming: number; onExit(at?: number): void }) {
  const t = guide.takeaway;
  const at = t?.plies.map((i) => data.plies[i]!.moveNumber) ?? [];
  const moves = [...new Set(at)];
  return (
    <div className="retry guide-end">
      <p className="t-3">{guide.tryFirst ? `You found ${found} of ${plies.length}` : `${plies.length} ${plies.length === 1 ? 'moment' : 'moments'}`}</p>
      <h1 className="serif guide-tip">{t ? t.tip : guide.finer ? 'A clean game for your level. These points are the next step up.' : 'That’s the whole of it.'}</h1>
      {t && (
        <p className="t-2">
          {moves.length === 1 ? `It would have helped on move ${moves[0]}.` : `It would have helped on moves ${moves.slice(0, -1).join(', ')} and ${moves.at(-1)}.`}
          {t.history ? ` ${t.history}` : ''}
        </p>
      )}
      {coming > 0 && (
        <p className="t-2">
          {coming === 1 ? 'One position comes' : `${coming} positions come`} back tomorrow in Tactics, under Review misses.
        </p>
      )}
      <div className="guide-end-actions">
        <Button variant="primary" onClick={() => onExit(plies[0]! + 1)}>
          Back to the game
        </Button>
        {guide.rest > 0 && <span className="t-3">{guide.rest === 1 ? 'One more mistake is' : `${guide.rest} more mistakes are`} marked in the move list.</span>}
      </div>
    </div>
  );
}

function RetryVerdict({ verdict, bestSan, bestEval }: { verdict: Verdict; bestSan?: string; bestEval: string }) {
  switch (verdict.kind) {
    case 'idle':
      return null;
    case 'checking':
      return <p className="t-2 mp-text">Checking {verdict.san} with the engine</p>;
    case 'error':
      return <p className="is-error mp-text">{verdict.message}</p>;
    case 'solution':
      return (
        <p className="mp-text">
          The engine’s choice is <span className="mono">{bestSan ?? 'shown on the board'}</span> ({bestEval}).
        </p>
      );
    case 'result':
      return (
        <div className="retry-verdict">
          <ClassGlyph cls={verdict.cls} size={16} />
          <p className="mp-text">
            {verdict.correct ? 'Correct. ' : 'Not quite. '}
            <span className="mono">{verdict.san}</span> rates {CLASS_LABEL[verdict.cls].toLowerCase()} ({verdict.evalText}).
          </p>
        </div>
      );
  }
}

function parseSq(k: string): number {
  return k.charCodeAt(0) - 97 + (Number(k[1]) - 1) * 8;
}
