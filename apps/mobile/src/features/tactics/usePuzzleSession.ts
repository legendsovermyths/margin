import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import type { Rating } from '@margin/core/trainer/glicko2';
import { ratePuzzle } from '@margin/core/trainer/glicko2';
import { judgeMove, nextReview, type Puzzle } from '@margin/core/trainer/puzzles';
import { INITIAL_FEN, fenOf, legalMoveFromUci, tryPositionFromFen } from '@margin/core/chess/position';
import { makeSan } from 'chessops/san';
import { getStore } from '../../data/store';
import { useStoreQuery } from '../../data/hooks';
import { loadRating, saveRating } from './data';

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
  /** A wrong move is on the board, about to be taken back. */
  wrongShown: boolean;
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

const tick = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

/**
 * Plays one puzzle at a time, as on the desktop. The opponent's first move is
 * animated, the solver must find each solution move (any mate is accepted),
 * and the opponent replies automatically. The first outcome is recorded once:
 * solved only if nothing went wrong and no help was used.
 */
export function usePuzzleSession(source: 'bank' | 'games' | 'review') {
  const [s, setS] = useState<SessionState>({ fen: INITIAL_FEN, status: 'idle', step: 1, failed: false, wrongShown: false, playedSan: [], rated: false, startedAt: 0 });
  const recorded = useRef(false);
  /** The position being solved while a wrong move is briefly shown. */
  const solvingFen = useRef('');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const ref = useRef(s);
  ref.current = s;

  // The stored rating, again whenever it changes (puzzles solved on another device change it).
  const stored = useStoreQuery((store) => loadRating(store), [], ['meta']);
  useEffect(() => {
    if (stored) setS((x) => (x.rating && x.rating.rating === stored.rating && x.rating.rd === stored.rd ? x : { ...x, rating: stored }));
  }, [stored]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const later = (fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  };

  const record = useCallback(
    async (solved: boolean) => {
      const cur = ref.current;
      if (recorded.current || !cur.puzzle) return;
      recorded.current = true;
      const p = cur.puzzle;
      const elapsedMs = Date.now() - cur.startedAt;
      const store = await getStore();
      let ratingAfter: number | undefined;
      if (cur.rated && cur.rating) {
        const next = ratePuzzle(cur.rating, { rating: p.rating, rd: p.rd }, solved);
        const delta = Math.round(next.rating) - Math.round(cur.rating.rating);
        ratingAfter = next.rating;
        setS((x) => ({ ...x, rating: next, ratingDelta: delta }));
        await saveRating(next);
      }
      await store.addAttempt({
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
      const existing = await store.getPuzzleReview(p.id);
      const review = nextReview(existing, p.id, solved);
      if (review) await store.putPuzzleReview(review);
      else if (existing) await store.deletePuzzleReview(p.id);
      setS((x) => ({ ...x, elapsedMs }));
    },
    [source],
  );

  /** Start a puzzle: show its position, then play the opponent's move. */
  const start = useCallback((puzzle: Puzzle | null, opts: { rated: boolean }) => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    recorded.current = false;
    if (!puzzle) {
      setS((x) => ({ ...x, puzzle: undefined, status: 'empty', fen: INITIAL_FEN, lastMove: undefined, hintSquare: undefined }));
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
      wrongShown: false,
      hintSquare: undefined,
      playedSan: [],
      ratingDelta: undefined,
      rated: opts.rated,
      startedAt: Date.now(),
      elapsedMs: undefined,
    }));
    later(() => {
      const first = puzzle.moves[0]!;
      setS((x) => ({ ...x, fen: apply(puzzle.fen, first), lastMove: [first.slice(0, 2), first.slice(2, 4)], status: 'solving', startedAt: Date.now() }));
    }, 600);
  }, []);

  const move = useCallback(
    (uci: string) => {
      const cur = ref.current;
      const p = cur.puzzle;
      if (!p || (cur.status !== 'solving' && cur.status !== 'wrong') || cur.wrongShown) return;
      const verdict = judgeMove(p, cur.fen, cur.step, uci);
      const san = sanOf(cur.fen, uci);
      if (verdict === 'wrong') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        const shown = apply(cur.fen, uci);
        const back = cur.fen;
        solvingFen.current = back;
        const lm = cur.lastMove;
        setS((x) => ({ ...x, fen: shown, lastMove: [uci.slice(0, 2), uci.slice(2, 4)], status: 'wrong', failed: true, wrongShown: true }));
        void record(false);
        later(() => setS((x) => (x.status === 'wrong' ? { ...x, fen: back, lastMove: lm, wrongShown: false } : x)), 650);
        return;
      }
      tick();
      const after = apply(cur.fen, uci);
      if (verdict === 'complete') {
        if (!cur.failed) later(() => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}), 180);
        setS((x) => ({ ...x, fen: after, lastMove: [uci.slice(0, 2), uci.slice(2, 4)], status: x.failed ? 'failed' : 'solved', playedSan: [...x.playedSan, san], hintSquare: undefined }));
        void record(!cur.failed);
        return;
      }
      setS((x) => ({ ...x, fen: after, lastMove: [uci.slice(0, 2), uci.slice(2, 4)], playedSan: [...x.playedSan, san], hintSquare: undefined, status: 'opponent' }));
      const reply = p.moves[cur.step + 1]!;
      later(() => {
        setS((x) => ({ ...x, fen: apply(after, reply), lastMove: [reply.slice(0, 2), reply.slice(2, 4)], step: x.step + 2, status: 'solving' }));
      }, 420);
    },
    [record],
  );

  const hint = useCallback(() => {
    const cur = ref.current;
    if (!cur.puzzle || (cur.status !== 'solving' && cur.status !== 'wrong')) return;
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
    timers.current = [];
    // If a wrong move is still displayed, rewind to the position being solved.
    let fen = cur.wrongShown ? solvingFen.current : cur.fen;
    // Moves of the line already on the board: none before the opponent's first move, and the
    // solver's move while the opponent's reply is pending.
    const applied = cur.status === 'opponent' ? (cur.step === 1 ? 0 : cur.step + 1) : cur.step;
    const rest = p.moves.slice(applied);
    setS((x) => ({ ...x, status: 'revealed', failed: true, wrongShown: false, hintSquare: undefined, fen }));
    rest.forEach((uci, k) => {
      later(() => {
        const san = sanOf(fen, uci);
        fen = apply(fen, uci);
        const f = fen;
        // The opponent's first move is the puzzle's setup, not part of the solution.
        setS((x) => ({ ...x, fen: f, lastMove: [uci.slice(0, 2), uci.slice(2, 4)], playedSan: applied + k === 0 ? x.playedSan : [...x.playedSan, san] }));
      }, 350 + k * 650);
    });
  }, [record]);

  /** Try the same puzzle again (no further effect on rating). */
  const retry = useCallback(() => {
    const p = ref.current.puzzle;
    if (!p) return;
    const keep = recorded.current;
    start(p, { rated: false });
    recorded.current = keep;
    setS((x) => ({ ...x, failed: true }));
  }, [start]);

  const setLoading = useCallback(() => setS((x) => ({ ...x, status: 'loading' })), []);

  return useMemo(() => ({ state: s, start, move, hint, reveal, retry, setLoading }), [s, start, move, hint, reveal, retry, setLoading]);
}
