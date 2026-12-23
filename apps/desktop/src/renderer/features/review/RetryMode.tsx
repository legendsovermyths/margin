import { useMemo, useState } from 'react';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { chessgroundDests } from 'chessops/compat';
import type { EngineEval, MoveClass } from '@margin/core/types';
import { ENGINE_PRESETS } from '@margin/core/types';
import { attemptAt, searchAttempt } from '@margin/core/classify/judge';
import { fenOf, legalMoveFromUci, positionFromFen } from '@margin/core/chess/position';
import type { EvalPosition } from '@margin/core/engine/requests';
import { pieceCount } from '@margin/core/net/tablebase';
import { formatEval } from '@margin/core/maths/winprob';
import { Button } from '../../design/components';
import { ClassGlyph } from '../../design/glyphs/ClassGlyph';
import { CLASS_LABEL, boardGlyph } from '../../design/glyphs/glyphs';
import { evaluatePositions } from '../../engine/nativeProvider';
import { probeTablebaseCached } from '../../analysis/tablebase';
import { moveLabel } from '../../lib/format';
import { useApp } from '../../lib/appState';
import { play } from '../../lib/sound';
import { moveArrow } from '../../lib/arrows';
import { Board } from './Board';
import { PromotionPicker } from './PromotionPicker';
import type { ReviewData } from './useReviewData';

type Verdict =
  | { kind: 'idle' }
  | { kind: 'checking'; san: string }
  | { kind: 'result'; san: string; uci: string; cls: MoveClass; evalText: string; correct: boolean }
  | { kind: 'solution' }
  | { kind: 'error'; message: string };

/**
 * "Find the better move" at each of your errors. An attempt is judged exactly
 * as the review judges the game's moves: right when it rates Excellent or better.
 */
export function RetryMode({
  data,
  plyIndices,
  orientation,
  onExit,
}: {
  data: ReviewData;
  plyIndices: number[];
  orientation: 'white' | 'black';
  onExit(): void;
}) {
  const [k, setK] = useState(0);
  const [verdict, setVerdict] = useState<Verdict>({ kind: 'idle' });
  const [solved, setSolved] = useState<Set<number>>(new Set());
  const plyIndex = plyIndices[k]!;
  const ply = data.plies[plyIndex]!;
  const before = data.evals[plyIndex]!;
  const best = before.lines[0];

  const pos = useMemo(() => positionFromFen(ply.fenBefore), [ply.fenBefore]);
  const [attemptFen, setAttemptFen] = useState<string>();
  const [attemptMove, setAttemptMove] = useState<[string, string]>();
  const [promo, setPromo] = useState<{ from: string; to: string }>();

  const reset = (next: number) => {
    setK(next);
    setVerdict({ kind: 'idle' });
    setAttemptFen(undefined);
    setAttemptMove(undefined);
    setPromo(undefined);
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
    try {
      const status = await window.margin.engine.status();
      const settings = await window.margin.settings.get();
      const search = async (p: EvalPosition) =>
        (await evaluatePositions([p], { limits: { nodes: p.only ? ENGINE_PRESETS[settings.enginePreset].duel : ENGINE_PRESETS[settings.enginePreset].nodes }, multipv: 3, version: status.version ?? 'unknown', exact: true }))[0]!;
      const exact = data.tablebase?.probes[plyIndex];
      const { verdict: c, after } = await searchAttempt(
        { ...data, evals: data.evals as EngineEval[], moves: data.classify!.moves, ratingAware: settings.ratingAware ?? true },
        plyIndex,
        attempt,
        search,
        { before: exact, after: exact && pieceCount(attempt.fen) <= 7 ? await probeTablebaseCached(attempt.fen) : undefined },
      );
      if (c.correct) setSolved((s) => new Set(s).add(plyIndex));
      if (soundOn) play(c.correct ? 'correct' : 'wrong');
      setVerdict({ kind: 'result', san, uci: attempt.uci, cls: c.cls, evalText: formatEval(after.lines[0]), correct: c.correct });
    } catch (e) {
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
  const bestSan = data.explain?.facts[plyIndex]?.bestSan;

  return (
    <div className="retry">
      <header className="review-head">
        <div className="review-title">
          <h1 className="serif review-players">Find the better move</h1>
          <p className="review-meta t-3">
            Position {k + 1} of {plyIndices.length} · {solved.size} solved
          </p>
        </div>
        <div className="review-actions">
          <Button variant="quiet" onClick={onExit}>
            Back to review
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
            <div className="mp-head">
              <ClassGlyph cls={played.cls} size={20} />
              <span className="mp-class">In the game</span>
              <span className="mp-move mono">
                {moveLabel(ply.moveNumber, ply.color)} {ply.san}
              </span>
            </div>
            <p className="mp-text">
              {ply.san} was {CLASS_LABEL[played.cls].toLowerCase() === 'miss' ? 'a miss' : `${/^[aeiou]/i.test(CLASS_LABEL[played.cls]) ? 'an' : 'a'} ${CLASS_LABEL[played.cls].toLowerCase()}`}. Play the move you would choose instead.
            </p>
            <RetryVerdict verdict={verdict} bestSan={bestSan} bestEval={formatEval(best)} />
            <div className="retry-actions">
              {(verdict.kind === 'result' && !verdict.correct) || verdict.kind === 'error' ? (
                <Button size="sm" onClick={() => { setAttemptFen(undefined); setAttemptMove(undefined); setVerdict({ kind: 'idle' }); }}>
                  Try again
                </Button>
              ) : null}
              {verdict.kind !== 'solution' && !(verdict.kind === 'result' && verdict.correct) && (
                <Button size="sm" variant="quiet" onClick={showSolution}>
                  Show the answer
                </Button>
              )}
              <span className="retry-nav">
                <Button size="sm" variant="quiet" disabled={k === 0} onClick={() => reset(k - 1)}>
                  Previous
                </Button>
                <Button size="sm" variant={verdict.kind === 'result' && verdict.correct ? 'primary' : 'default'} disabled={k >= plyIndices.length - 1} onClick={() => reset(k + 1)}>
                  Next position
                </Button>
              </span>
            </div>
          </div>
        </div>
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
