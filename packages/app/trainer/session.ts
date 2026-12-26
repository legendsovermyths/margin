import { makeSan } from 'chessops/san';
import { ratePuzzle, type Rating } from '@margin/core/trainer/glicko2';
import { hintTheme, judgeMove, nextReview, themeLabel, type Attempt, type DailyTag, type Place, type Puzzle, type ReviewItem, type RushTag, type SetTag } from '@margin/core/trainer/puzzles';
import type { Refutation } from '@margin/core/trainer/refute';
import { INITIAL_FEN, fenOf, legalMoveFromUci, sanOfUci, tryPositionFromFen } from '@margin/core/chess/position';
import type { PuzzleAttemptRow } from '../db/rows';

export type SessionStatus = 'idle' | 'loading' | 'opponent' | 'solving' | 'checking' | 'wrong' | 'solved' | 'failed' | 'revealed' | 'empty';
export type PuzzleSource = PuzzleAttemptRow['source'];

export interface SessionState {
  puzzle?: Puzzle;
  fen: string;
  lastMove?: [string, string];
  status: SessionStatus;
  /** Index into puzzle.moves of the move the solver must find. */
  step: number;
  /** The solver got something wrong, used a hint, or revealed the solution. */
  failed: boolean;
  /** A wrong move, and the answer to it, is on the board for a moment before it is taken back. */
  wrongShown: boolean;
  /** Why the last wrong move doesn't work. */
  refutation?: string;
  /** Help given for this move so far, a step at a time: what to look for, the piece, where it goes. */
  hint?: { text?: string; from?: string; to?: string };
  /** What to do, in place of "Find the best move". */
  prompt?: string;
  /** The solver isn't told whether there is a tactic. */
  blind?: boolean;
  /** Solution moves played so far, in SAN, for display. */
  playedSan: string[];
  rating?: Rating;
  ratingDelta?: number;
  /** This puzzle counts towards the rating. */
  rated: boolean;
  elapsedMs?: number;
}

export interface StartOptions {
  source: PuzzleSource;
  rated: boolean;
  daily?: DailyTag;
  mode?: Attempt['mode'];
  rush?: RushTag;
  set?: SetTag;
  prompt?: string;
  blind?: boolean;
  /** Carry on from here instead of the start. */
  at?: Place;
  /** Told where the solver is after every step, and null once the puzzle is over, so it can be left and picked up again. */
  keep?(place: Place | null): void;
}

/** What a move sounds or feels like; each app plays it its own way. */
export type Feedback = { kind: 'move'; san: string; by: 'solver' | 'opponent' } | { kind: 'wrong' } | { kind: 'correct' };

export interface SessionDeps {
  addAttempt(a: PuzzleAttemptRow): Promise<unknown>;
  getReview(puzzleId: string): Promise<ReviewItem | undefined>;
  putReview(r: ReviewItem): Promise<unknown>;
  deleteReview(puzzleId: string): Promise<unknown>;
  saveRating(r: Rating): Promise<unknown>;
  feedback(f: Feedback): void;
  /** Why a wrong move fails, from the engine. */
  refute?(fen: string, uci: string): Promise<Refutation | undefined>;
  /** Is this a sound move in a quiet position? */
  sound?(fen: string, uci: string): Promise<boolean>;
}

const SHOW_WRONG = 650;
const OPENING = 600;
/** In a rush, everything between moves is quicker. */
const OPENING_RUSH = 250;
/** How long the board waits for the engine's answer before taking a wrong move back without it. */
const WAIT_REPLY = 1200;
const SHOW_REPLY = 1100;

const squares = (uci: string): [string, string] => [uci.slice(0, 2), uci.slice(2, 4)];

/** `fen` after `uci`, and the move in SAN. */
function play(fen: string, uci: string): { fen: string; san: string } {
  const pos = tryPositionFromFen(fen)!;
  const m = legalMoveFromUci(pos, uci)!;
  const san = makeSan(pos, m);
  pos.play(m);
  return { fen: fenOf(pos), san };
}

/** The tags an attempt carries: what it was part of. */
function pickTags({ daily, mode, rush, set }: StartOptions): Partial<PuzzleAttemptRow> {
  return Object.fromEntries(Object.entries({ daily, mode, rush, set }).filter(([, v]) => v !== undefined));
}

/** The board after the first `step` moves of a puzzle, and the solver's among them. */
function upTo(p: Puzzle, step: number): Pick<SessionState, 'fen' | 'lastMove' | 'playedSan'> {
  let { fen } = p;
  const playedSan: string[] = [];
  p.moves.slice(0, step).forEach((uci, i) => {
    const after = play(fen, uci);
    fen = after.fen;
    if (i % 2) playedSan.push(after.san);
  });
  return { fen, lastMove: squares(p.moves[step - 1]!), playedSan };
}

const START: SessionState = { fen: INITIAL_FEN, status: 'idle', step: 1, failed: false, wrongShown: false, playedSan: [], rated: false };

/**
 * Plays one puzzle at a time, for both apps. The opponent's first move is
 * animated, the solver must find each solution move (any mate is accepted),
 * and the opponent replies automatically. A wrong move is answered on the
 * board, then taken back to try again. The first outcome is recorded once:
 * solved only if nothing went wrong and no help was used.
 */
export class PuzzleSession {
  private state: SessionState = START;
  private listeners = new Set<() => void>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private opts: StartOptions = { source: 'bank', rated: false };
  private recorded = false;
  /** Time spent on the puzzle before it was picked up again. */
  private spentMs = 0;
  private startedAt = 0;
  /** Done once the last puzzle's outcome is stored; wait for it before asking for the next. */
  settled: Promise<unknown> = Promise.resolve();
  /** The position being solved, while a wrong move is on the board. */
  private solving: Pick<SessionState, 'fen' | 'lastMove'> = { fen: INITIAL_FEN };
  /** Changes with every puzzle and wrong move, so a late engine answer is dropped. */
  private turn = 0;

  constructor(private readonly deps: SessionDeps) {}

  readonly getState = (): SessionState => this.state;
  readonly subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<SessionState>) {
    this.replace({ ...this.state, ...patch });
  }

  private replace(state: SessionState) {
    this.state = state;
    this.listeners.forEach((l) => l());
  }

  private later(fn: () => void, ms: number) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  private clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers.clear();
  }

  readonly dispose = () => {
    this.turn++;
    this.clearTimers();
  };

  /** The stored rating, when it is loaded or changes elsewhere. */
  readonly setRating = (rating: Rating) => {
    const r = this.state.rating;
    if (r?.rating !== rating.rating || r.rd !== rating.rd) this.set({ rating });
  };

  readonly setLoading = () => this.set({ status: 'loading' });

  /** Back to the start position, with no puzzle. */
  readonly reset = (status: 'idle' | 'empty' = 'idle') => {
    this.dispose();
    this.replace({ ...START, rating: this.state.rating, status });
  };

  /** Start a puzzle: show its position, then play the opponent's move. */
  readonly start = (puzzle: Puzzle | null, opts: StartOptions) => {
    if (!puzzle) return this.reset('empty');
    this.opts = opts;
    this.recorded = !!opts.at?.failed;
    this.spentMs = opts.at?.spentMs ?? 0;
    this.begin(puzzle, opts.rated, opts.at?.failed, opts.at?.step);
    this.keepPlace();
  };

  /** Remember where the solver is; a retry of a finished puzzle isn't kept. */
  private keepPlace() {
    const { puzzle: p, step, failed } = this.state;
    if (p) this.opts.keep?.({ puzzleId: p.id, step, failed, spentMs: this.elapsed() });
  }

  /** Over: once its outcome is stored, there is nothing to come back to. */
  private finish(solved: boolean) {
    const { keep } = this.opts;
    this.opts = { ...this.opts, keep: undefined };
    this.settled = this.record(solved)
      .then(() => keep?.(null))
      .catch(() => {});
  }

  private elapsed(): number {
    return this.spentMs + Date.now() - this.startedAt;
  }

  private get rushing(): boolean {
    return this.opts.mode === 'rush';
  }

  private begin(puzzle: Puzzle, rated: boolean, failed = false, step = 1) {
    this.dispose();
    this.startedAt = Date.now();
    const fresh: SessionState = { ...START, rating: this.state.rating, puzzle, fen: puzzle.fen, status: 'opponent', rated, failed, prompt: this.opts.prompt, blind: this.opts.blind || puzzle.quiet };
    if (step > 1) return this.replace({ ...fresh, ...upTo(puzzle, step), step, status: 'solving' });
    this.replace(fresh);
    this.later(() => {
      const first = puzzle.moves[0]!;
      const after = play(puzzle.fen, first);
      this.deps.feedback({ kind: 'move', san: after.san, by: 'opponent' });
      this.startedAt = Date.now();
      this.set({ fen: after.fen, lastMove: squares(first), status: 'solving' });
    }, this.rushing ? OPENING_RUSH : OPENING);
  }

  private get canPlay(): boolean {
    return !!this.state.puzzle && (this.state.status === 'solving' || this.state.status === 'wrong') && !this.state.wrongShown;
  }

  readonly move = (uci: string) => {
    const { fen, step, puzzle } = this.state;
    if (!puzzle || !this.canPlay || !sanOfUci(fen, uci)) return;
    const verdict = judgeMove(puzzle, fen, step, uci);
    if (verdict === 'wrong' && puzzle.quiet && this.deps.sound) return this.check(uci, this.deps.sound);
    if (verdict === 'wrong') return this.wrong(uci);
    this.right(uci, verdict === 'complete');
  };

  /** In a quiet position many moves will do, so the engine decides. */
  private check(uci: string, sound: NonNullable<SessionDeps['sound']>) {
    const { fen, lastMove } = this.state;
    this.solving = { fen, lastMove };
    this.set({ fen: play(fen, uci).fen, lastMove: squares(uci), status: 'checking', wrongShown: true, refutation: undefined });
    const turn = ++this.turn;
    void sound(fen, uci)
      .catch(() => undefined)
      .then((ok) => {
        if (turn !== this.turn) return;
        if (ok === undefined) this.set({ ...this.solving, status: 'solving', wrongShown: false, refutation: 'Stockfish couldn’t check that move. Try again.' });
        else if (ok) this.right(uci, true);
        else this.wrong(uci);
      });
  }

  /** The position being solved, without a move that is only being shown. */
  private get at(): Pick<SessionState, 'fen' | 'lastMove'> {
    return this.state.wrongShown ? this.solving : this.state;
  }

  private right(uci: string, complete: boolean) {
    const s = this.state;
    const p = s.puzzle!;
    const { fen, san } = play(this.at.fen, uci);
    this.deps.feedback({ kind: 'move', san, by: 'solver' });
    const moved: Partial<SessionState> = { fen, lastMove: squares(uci), playedSan: [...s.playedSan, san], hint: undefined, refutation: undefined, wrongShown: false };
    this.turn++;
    if (complete) {
      if (!s.failed) this.later(() => this.deps.feedback({ kind: 'correct' }), 180);
      this.set({ ...moved, status: s.failed ? 'failed' : 'solved' });
      this.finish(!s.failed);
      return;
    }
    this.set({ ...moved, status: 'opponent' });
    const reply = p.moves[s.step + 1]!;
    this.later(() => {
      const after = play(fen, reply);
      this.deps.feedback({ kind: 'move', san: after.san, by: 'opponent' });
      this.set({ fen: after.fen, lastMove: squares(reply), step: s.step + 2, status: 'solving' });
      this.keepPlace();
    }, this.rushing ? OPENING_RUSH : 420);
  }

  /** Show a wrong move and the answer to it, then take both back. A rush moves straight on. */
  private wrong(uci: string) {
    const { fen, lastMove } = this.at;
    this.deps.feedback({ kind: 'wrong' });
    this.solving = { fen, lastMove };
    const after = play(fen, uci).fen;
    void this.record(false, uci);
    if (this.rushing) {
      this.turn++;
      return this.set({ fen: after, lastMove: squares(uci), status: 'failed', failed: true });
    }
    this.set({ fen: after, lastMove: squares(uci), status: 'wrong', failed: true, wrongShown: true, refutation: undefined });
    this.keepPlace();

    const turn = ++this.turn;
    const takeBack = () => {
      if (turn === this.turn) this.set({ ...this.solving, wrongShown: false });
    };
    const asked = this.deps.refute?.(fen, uci);
    if (!asked) return this.later(takeBack, SHOW_WRONG);
    const shownAt = Date.now();
    const giveUp = setTimeout(() => {
      this.timers.delete(giveUp);
      takeBack();
    }, WAIT_REPLY);
    this.timers.add(giveUp);
    void asked
      .catch(() => undefined)
      .then((r) => {
        if (turn !== this.turn) return;
        // Too late to show it on the board: the sentence still helps.
        if (!this.state.wrongShown) return this.set({ refutation: r?.text });
        clearTimeout(giveUp);
        this.timers.delete(giveUp);
        this.later(
          () => {
            if (turn !== this.turn) return;
            if (!r?.reply) {
              this.set({ refutation: r?.text });
              return takeBack();
            }
            const answer = play(after, r.reply);
            this.deps.feedback({ kind: 'move', san: answer.san, by: 'opponent' });
            this.set({ fen: answer.fen, lastMove: squares(r.reply), refutation: r.text });
            this.later(takeBack, SHOW_REPLY);
          },
          Math.max(0, SHOW_WRONG - 200 - (Date.now() - shownAt)),
        );
      });
  }

  /** The next bit of help: whether there is a tactic, what to look for, then the piece, then where it goes. */
  readonly hint = () => {
    const p = this.state.puzzle;
    if (!p || !this.canPlay || this.rushing) return;
    const { hint, step, blind } = this.state;
    const [from, to] = squares(p.moves[step]!);
    const theme = step === 1 && !p.quiet ? hintTheme(p) : undefined;
    const texts = step > 1 ? [] : [...(blind ? [p.quiet ? 'No tactic here. Look for a good, safe move.' : 'There is a tactic here.'] : []), ...(theme ? [`Theme: ${themeLabel(theme).toLowerCase()}`] : [])];
    const text = texts[hint?.text ? texts.indexOf(hint.text) + 1 : 0];
    const next = text && !hint?.from ? { text } : !hint?.from ? { ...hint, from } : { ...hint, to };
    this.set({ hint: next, failed: true });
    void this.record(false);
    this.keepPlace();
  };

  /** Play the rest of the solution on the board. */
  readonly reveal = () => {
    const s = this.state;
    const p = s.puzzle;
    if (!p || this.rushing || !['opponent', 'solving', 'checking', 'wrong'].includes(s.status)) return;
    this.finish(false);
    this.dispose();
    // If a wrong move is still displayed, rewind to the position being solved.
    let { fen } = this.at;
    // Moves of the line already on the board: none before the opponent's first move, and the
    // solver's move while the opponent's reply is pending.
    const applied = s.status === 'opponent' ? (s.step === 1 && !s.playedSan.length ? 0 : s.step + 1) : s.step;
    this.set({ status: 'revealed', failed: true, wrongShown: false, hint: undefined, refutation: undefined, fen });
    p.moves.slice(applied).forEach((uci, k) => {
      this.later(
        () => {
          const next = play(fen, uci);
          fen = next.fen;
          const setup = applied + k === 0;
          this.deps.feedback({ kind: 'move', san: next.san, by: (applied + k) % 2 ? 'solver' : 'opponent' });
          // The opponent's first move is the puzzle's setup, not part of the solution.
          this.set({ fen, lastMove: squares(uci), playedSan: setup ? this.state.playedSan : [...this.state.playedSan, next.san] });
        },
        350 + k * 650,
      );
    });
  };

  /** Try the same puzzle again (no further effect on rating). */
  readonly retry = () => {
    if (!this.state.puzzle) return;
    this.spentMs = 0;
    this.begin(this.state.puzzle, false, true);
  };

  private async record(solved: boolean, wrong?: string) {
    const { puzzle: p, rating, rated, failed } = this.state;
    if (this.recorded || !p) return;
    this.recorded = true;
    const at = Date.now();
    const elapsedMs = this.elapsed();
    let ratingAfter: number | undefined;
    const patch: Partial<SessionState> = { elapsedMs };
    if (rated && rating) {
      const next = ratePuzzle(rating, { rating: p.rating, rd: p.rd }, solved);
      ratingAfter = next.rating;
      patch.rating = next;
      patch.ratingDelta = Math.round(next.rating) - Math.round(rating.rating);
      await this.deps.saveRating(next);
    }
    if (this.state.puzzle === p) this.set(patch);
    await this.deps.addAttempt({
      puzzleId: p.id,
      at,
      puzzleRating: p.rating,
      themes: p.themes,
      solved,
      assisted: failed && !solved && !wrong,
      timeMs: elapsedMs,
      ratingAfter,
      rated,
      ...(wrong ? { wrong } : {}),
      ...pickTags(this.opts),
      puzzle: p,
      source: this.opts.source,
    });
    // A set brings its own misses back, round after round.
    if (this.opts.mode === 'set') return;
    const existing = await this.deps.getReview(p.id);
    const review = nextReview(existing, p.id, solved);
    if (review) await this.deps.putReview(review);
    else if (existing) await this.deps.deleteReview(p.id);
  }
}
