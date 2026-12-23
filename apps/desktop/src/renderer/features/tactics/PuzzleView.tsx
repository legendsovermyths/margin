import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { chessgroundDests } from 'chessops/compat';
import { opponentElo, solverColor, themeLabel, type Puzzle } from '@margin/core/trainer/puzzles';
import { addLine, createTree } from '@margin/core/analysis/tree';
import { pvPositions, tryPositionFromFen } from '@margin/core/chess/position';
import type { PuzzleSession, SessionState } from '@margin/app/trainer/session';
import { Button, Kbd } from '../../design/components';
import { Board } from '../review/Board';
import { PromotionPicker } from '../review/PromotionPicker';
import { useBoard, usePractice } from '../analysis/store';
import { useWhy } from './useWhy';

export const isFinished = (s: SessionState) => s.status === 'solved' || s.status === 'failed' || s.status === 'revealed';

/** The puzzle board. After a wrong move is taken back, the solver tries again. */
export function PuzzleBoard({ state, session }: { state: SessionState; session: PuzzleSession }) {
  const [promo, setPromo] = useState<{ from: Key; to: Key }>();
  const orientation = state.puzzle ? solverColor(state.puzzle) : 'white';
  const pos = useMemo(() => tryPositionFromFen(state.fen), [state.fen]);
  const canMove = (state.status === 'solving' || (state.status === 'wrong' && !state.wrongShown)) && !promo;
  useEffect(() => setPromo(undefined), [state.fen]);

  const onMove = useCallback(
    (from: Key, to: Key) => {
      const piece = pos?.board.get(from.charCodeAt(0) - 97 + (Number(from[1]) - 1) * 8);
      if (piece?.role === 'pawn' && (to[1] === '8' || to[1] === '1')) setPromo({ from, to });
      else session.move(`${from}${to}`);
    },
    [pos, session],
  );
  const movable = useMemo(() => (canMove && pos ? { color: orientation, dests: chessgroundDests(pos) as Map<Key, Key[]>, onMove } : undefined), [canMove, pos, orientation, onMove]);
  const shapes = useMemo<DrawShape[]>(() => {
    const { from, to } = state.hint ?? {};
    return from ? [{ orig: from as Key, dest: to as Key | undefined, brush: 'green' }] : [];
  }, [state.hint]);

  return (
    <div className="tt-board-wrap">
      <Board fen={state.fen} orientation={orientation} lastMove={state.lastMove} check={pos?.isCheck()} shapes={shapes} movable={movable} />
      {promo && (
        <PromotionPicker
          color={orientation}
          onPick={(r) => {
            setPromo(undefined);
            session.move(`${promo.from}${promo.to}${r}`);
          }}
          onCancel={() => setPromo(undefined)}
        />
      )}
    </div>
  );
}

/** "You play White", or whose move is being shown. */
export function sideLine(s: SessionState): string {
  if (!s.puzzle) return 'Puzzle';
  return s.status === 'opponent' && s.step === 1 ? 'Opponent to move' : `You play ${solverColor(s.puzzle) === 'white' ? 'White' : 'Black'}`;
}

/** What to do now and, once the puzzle is over, why the solution works. */
export function PuzzlePanel({ state, session, onNext, quietRating }: { state: SessionState; session: PuzzleSession; onNext(): void; /** In a daily session, the puzzle's rating isn't shown. */ quietRating?: boolean }) {
  const p = state.puzzle;
  const finished = isFinished(state);
  const why = useWhy(p, finished);
  const navigate = useNavigate();
  if (!p) return null;
  const side = solverColor(p) === 'white' ? 'White' : 'Black';

  const open = (at: 'start' | 'end') => {
    const t = createTree(p.fen);
    const path = addLine(t, [], p.moves);
    // Playing it out starts after the solution, against Stockfish at about your level.
    usePractice.getState().set({ active: at === 'end', side: solverColor(p) === 'white' ? 'w' : 'b', ...(at === 'end' ? { elo: opponentElo(state.rating?.rating ?? 1500) } : {}) });
    useBoard.getState().load(t, { source: { kind: 'scratch', title: `Puzzle ${p.id}` }, path: at === 'end' ? path : path.slice(0, 1), orientation: solverColor(p) });
    navigate('/analysis');
  };
  const ended = pvPositions(p.fen, p.moves).pop()?.isEnd() ?? true;

  return (
    <section className="tt-status" data-status={state.status}>
      <Message state={state} side={side} />
      {!finished && state.refutation && <p className="t-2 tt-refutation">{state.refutation}</p>}
      {!finished && state.hint?.text && <p className="t-2 tt-hint">{state.hint.text}</p>}

      {finished && (
        <div className="tt-info">
          <p className="mono tt-solution">{state.playedSan.join(' ')}</p>
          {(why.lines.length > 0 || why.checking) && (
            <div className="tt-why">
              {why.lines.map((l) => (
                <p key={l}>{l}</p>
              ))}
              {why.checking && <p className="t-3">Checking with the engine</p>}
            </div>
          )}
          <Origin puzzle={p} quietRating={quietRating} />
        </div>
      )}

      <div className="tt-actions">
        {finished ? (
          <>
            <Button variant="primary" onClick={onNext}>
              Next puzzle <Kbd>n</Kbd>
            </Button>
            <Button size="sm" variant="quiet" onClick={session.retry}>
              Retry <Kbd>r</Kbd>
            </Button>
            <Button size="sm" variant="quiet" onClick={() => open('start')}>
              Analyse
            </Button>
            {!ended && (
              <Button size="sm" variant="quiet" onClick={() => open('end')} title="Carry on from here against Stockfish">
                Play it out
              </Button>
            )}
            {p.game && (
              <Button size="sm" variant="quiet" onClick={() => void window.margin.app.openExternal(`https://lichess.org/${p.game}`)}>
                Original game
              </Button>
            )}
            {p.source && (
              <Button size="sm" variant="quiet" onClick={() => navigate(`/game/${encodeURIComponent(p.source!.gameId)}`)}>
                Open game
              </Button>
            )}
          </>
        ) : (
          <>
            <Button size="sm" onClick={session.hint} disabled={(state.status !== 'solving' && state.status !== 'wrong') || state.wrongShown || !!state.hint?.to}>
              {state.hint ? 'More help' : 'Hint'} <Kbd>h</Kbd>
            </Button>
            <Button size="sm" variant="quiet" onClick={session.reveal}>
              Show solution <Kbd>s</Kbd>
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

function Origin({ puzzle: p, quietRating }: { puzzle: Puzzle; quietRating?: boolean }) {
  return (
    <>
      {p.source ? (
        <p className="t-2">
          From your game{p.source.opponent ? ` against ${p.source.opponent}` : ''}
          {p.source.played ? `, where you played ${p.source.played}` : ''}
        </p>
      ) : (
        !quietRating && (
          <p className="t-2">
            Puzzle rating <span className="mono">{p.rating}</span>
          </p>
        )
      )}
      {p.themes.length > 0 && <p className="t-3 tt-themes">{p.themes.map(themeLabel).join(' · ')}</p>}
    </>
  );
}

function Message({ state, side }: { state: SessionState; side: string }): ReactNode {
  switch (state.status) {
    case 'opponent':
      if (state.step === 1 && !state.playedSan.length) return <p className="tt-msg t-2">Watch the opponent’s move</p>;
      return <p className="tt-msg">Correct. Keep going: find the best move for {side}</p>;
    case 'solving':
      return <p className="tt-msg">{state.playedSan.length ? `Correct. Keep going: find the best move for ${side}` : (state.prompt ?? `Find the best move for ${side}`)}</p>;
    case 'checking':
      return <p className="tt-msg t-2">Checking your move</p>;
    case 'wrong':
      return <p className="tt-msg is-error">{!state.blind ? 'That’s not it. Try again' : state.puzzle?.quiet ? 'That gives something away. Try again' : 'There was something better. Try again'}</p>;
    case 'solved':
      return <p className="tt-msg is-good">Solved{state.elapsedMs ? ` in ${(state.elapsedMs / 1000).toFixed(1)}s` : ''}</p>;
    case 'failed':
      return <p className="tt-msg">Solved, not cleanly. It will come back for review.</p>;
    case 'revealed':
      return <p className="tt-msg">Solution shown. It will come back for review.</p>;
    default:
      return <p className="tt-msg t-2">Finding a puzzle</p>;
  }
}

/** Keyboard: n (or Enter once finished) next, h hint, s solution, r retry. */
export function usePuzzleKeys(state: SessionState, session: PuzzleSession, next: () => void) {
  const finished = isFinished(state);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea') || e.metaKey || e.ctrlKey) return;
      if ((e.key === 'n' || e.key === 'Enter') && (finished || !state.puzzle)) {
        // Enter on a focused button presses that button instead.
        if (e.key === 'Enter' && (e.target as HTMLElement).closest('button')) return;
        next();
      } else if (e.key === 'h') session.hint();
      else if (e.key === 's') session.reveal();
      else if (e.key === 'r' && finished) session.retry();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, finished, state.puzzle, session]);
}
