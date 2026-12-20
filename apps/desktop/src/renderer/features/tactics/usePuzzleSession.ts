import { useCallback, useEffect, useRef, useState } from 'react';
import type { Rating } from '@margin/core/trainer/glicko2';
import { ratePuzzle } from '@margin/core/trainer/glicko2';
import { judgeMove, nextReview, type Puzzle } from '@margin/core/trainer/puzzles';
import { INITIAL_FEN, fenOf, legalMoveFromUci, tryPositionFromFen } from '@margin/core/chess/position';
import { makeSan } from 'chessops/san';
import { db } from '../../db/schema';
import { play as playSound } from '../../lib/sound';
import { useApp } from '../../lib/appState';
import { loadRating, saveRating } from './store';

export type SessionStatus = 'idle' | 'loading' | 'opponent' | 'solving' | 'wrong' | 'solved' | 'failed' | 'revealed' | 'empty';

export interface SessionState {
  puzzle?: Puzzle;
  fen: string;
  lastMove?: [string, string];
  status: SessionStatus;
  /** Index into puzzle.moves of the move the solver must find. */
  step: number;
  /** The solver got something wrong, used a hint, or revealed the solution. */
  failed: boolean;
  /** A wrong move is on the board for a moment before it is taken back; no moves meanwhile. */
  wrongShown?: boolean;
  hintSquare?: string;
  /** Solution moves played so far, in SAN, for display. */
  playedSan: string[];
  rating?: Rating;
  ratingDelta?: number;
  /** This puzzle counts towards the rating. */
  rated: boolean;
  startedAt: number;
  elapsedMs?: number;
}

const START_FEN = INITIAL_FEN;

function sanOf(fen: string, uci: string): string {
  const pos = tryPositionFromFen(fen);
  const m = pos && legalMoveFromUci(pos, uci);
  return pos && m ? makeSan(pos, m) : uci;
}

function apply(fen: string, uci: string): string {
  const pos = tryPositionFromFen(fen)!;
  pos.play(legalMoveFromUci(pos, uci)!);
  return fenOf(pos);
}

function soundForSan(san: string) {
  return san.includes('#') ? 'end' : san.includes('+') ? 'check' : san.startsWith('O-O') ? 'castle' : san.includes('x') ? 'capture' : 'move';
}

/**
 * Plays one puzzle at a time. The opponent's first move is animated, the solver
 * must find each solution move (any mate is accepted), and the opponent replies
 * automatically. The first outcome is recorded once: solved only if nothing went
 * wrong and no help was used.
 */
export function usePuzzleSession(source: 'bank' | 'games' | 'review') {
  const [s, setS] = useState<SessionState>({ fen: START_FEN, status: 'idle', step: 1, failed: false, playedSan: [], rated: false, startedAt: 0 });
  const soundOn = useApp((st) => st.settings?.sound ?? true);
  const recorded = useRef(false);
  /** The position being solved while a wrong move is briefly shown. */
  const solvingFen = useRef('');
  const timers = useRef<number[]>([]);
  const ref = useRef(s);
  ref.current = s;

  useEffect(() => {
    const reload = () => void loadRating().then((rating) => setS((x) => ({ ...x, rating })));
    reload();
    // Puzzles solved on another device change the rating.
    window.addEventListener('margin:synced', reload);
    return () => {
      window.removeEventListener('margin:synced', reload);
      timers.current.forEach(clearTimeout);
    };
  }, []);

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };

  const sound = useCallback((k: Parameters<typeof playSound>[0]) => soundOn && playSound(k), [soundOn]);

  const record = useCallback(
    async (solved: boolean) => {
      const cur = ref.current;
      if (recorded.current || !cur.puzzle) return;
      recorded.current = true;
      const p = cur.puzzle;
      const elapsedMs = Date.now() - cur.startedAt;
      let ratingAfter: number | undefined;
      let delta: number | undefined;
      if (cur.rated && cur.rating) {
        const next = ratePuzzle(cur.rating, { rating: p.rating, rd: p.rd }, solved);
        delta = Math.round(next.rating) - Math.round(cur.rating.rating);
        ratingAfter = next.rating;
        await saveRating(next);
        setS((x) => ({ ...x, rating: next, ratingDelta: delta }));
      }
      await db.puzzleAttempts.add({
        puzzleId: p.id,
        at: Date.now(),
        puzzleRating: p.rating,
        themes: p.themes,
        solved,
        assisted: cur.failed && !solved,
        timeMs: elapsedMs,
        ratingAfter,
        rated: cur.rated,
        puzzle: p,
        source,
      });
      const existing = await db.puzzleReview.get(p.id);
      const review = nextReview(existing, p.id, solved);
      if (review) await db.puzzleReview.put(review);
      else if (existing) await db.puzzleReview.delete(p.id);
      setS((x) => ({ ...x, elapsedMs }));
    },
    [source],
  );

  /** Start a puzzle: show its position, then play the opponent's move. */
  const start = useCallback(
    (puzzle: Puzzle | null, opts: { rated: boolean }) => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
      recorded.current = false;
      if (!puzzle) {
        setS((x) => ({ ...x, puzzle: undefined, status: 'empty' }));
        return;
      }
      setS((x) => ({
        ...x,
        puzzle,
        fen: puzzle.fen,
        lastMove: undefined,
        status: 'opponent',
        step: 1,
        failed: false,
        hintSquare: undefined,
        playedSan: [],
        ratingDelta: undefined,
        rated: opts.rated,
        startedAt: Date.now(),
        elapsedMs: undefined,
      }));
      later(() => {
        const first = puzzle.moves[0]!;
        sound(soundForSan(sanOf(puzzle.fen, first)));
        setS((x) => ({ ...x, fen: apply(puzzle.fen, first), lastMove: [first.slice(0, 2), first.slice(2, 4)], status: 'solving', startedAt: Date.now() }));
      }, 600);
    },
    [sound],
  );

  const move = useCallback(
    (uci: string) => {
      const cur = ref.current;
      const p = cur.puzzle;
      if (!p || (cur.status !== 'solving' && cur.status !== 'wrong') || cur.wrongShown) return;
      const verdict = judgeMove(p, cur.fen, cur.step, uci);
      const san = sanOf(cur.fen, uci);
      if (verdict === 'wrong') {
        sound('wrong');
        const shown = apply(cur.fen, uci);
        const back = cur.fen;
        solvingFen.current = back;
        const lm = cur.lastMove;
        setS((x) => ({ ...x, fen: shown, lastMove: [uci.slice(0, 2), uci.slice(2, 4)], status: 'wrong', failed: true, wrongShown: true }));
        void record(false);
        later(() => setS((x) => (x.status === 'wrong' ? { ...x, fen: back, lastMove: lm, wrongShown: false } : x)), 650);
        return;
      }
      sound(soundForSan(san));
      const after = apply(cur.fen, uci);
      if (verdict === 'complete') {
        later(() => sound('correct'), 180);
        setS((x) => ({ ...x, fen: after, lastMove: [uci.slice(0, 2), uci.slice(2, 4)], status: x.failed ? 'failed' : 'solved', playedSan: [...x.playedSan, san], hintSquare: undefined }));
        void record(!cur.failed);
        return;
      }
      setS((x) => ({ ...x, fen: after, lastMove: [uci.slice(0, 2), uci.slice(2, 4)], playedSan: [...x.playedSan, san], hintSquare: undefined, status: 'opponent' }));
      const reply = p.moves[cur.step + 1]!;
      later(() => {
        sound(soundForSan(sanOf(after, reply)));
        setS((x) => ({ ...x, fen: apply(after, reply), lastMove: [reply.slice(0, 2), reply.slice(2, 4)], step: x.step + 2, status: 'solving' }));
      }, 420);
    },
    [record, sound],
  );

  const hint = useCallback(() => {
    const cur = ref.current;
    if (!cur.puzzle || cur.status !== 'solving' && cur.status !== 'wrong') return;
    setS((x) => ({ ...x, hintSquare: cur.puzzle!.moves[cur.step]!.slice(0, 2), failed: true }));
    void record(false);
  }, [record]);

  /** Play the rest of the solution on the board. */
  const reveal = useCallback(() => {
    const cur = ref.current;
    const p = cur.puzzle;
    if (!p || cur.status === 'solved' || cur.status === 'revealed') return;
    void record(false);
    timers.current.forEach(clearTimeout);
    // If a wrong move is still displayed, rewind to the position being solved.
    let fen = cur.status === 'wrong' ? solvingFen.current : cur.fen;
    const rest = p.moves.slice(cur.step);
    const start0 = fen;
    setS((x) => ({ ...x, status: 'revealed', failed: true, hintSquare: undefined, fen: start0 }));
    rest.forEach((uci, k) => {
      later(() => {
        sound(soundForSan(sanOf(fen, uci)));
        const san = sanOf(fen, uci);
        fen = apply(fen, uci);
        const f = fen;
        setS((x) => ({ ...x, fen: f, lastMove: [uci.slice(0, 2), uci.slice(2, 4)], playedSan: [...x.playedSan, san] }));
      }, 350 + k * 650);
    });
  }, [record, sound]);

  /** Try the same puzzle again (no further effect on rating). */
  const retry = useCallback(() => {
    const p = ref.current.puzzle;
    if (!p) return;
    const keep = recorded.current;
    start(p, { rated: false });
    recorded.current = keep;
    setS((x) => ({ ...x, failed: true }));
  }, [start]);

  return { state: s, start, move, hint, reveal, retry, setLoading: () => setS((x) => ({ ...x, status: 'loading' })) };
}
