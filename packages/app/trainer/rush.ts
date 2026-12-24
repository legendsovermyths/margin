import { RUSH_MISSES, rushMs } from '@margin/core/trainer/rush';
import type { RushKind } from '@margin/core/trainer/puzzles';
import type { Practice } from './practice';
import type { PuzzleSession } from './session';

export interface RushState {
  status: 'idle' | 'running' | 'over';
  kind: RushKind;
  theme?: string;
  id?: string;
  solved: number;
  misses: number;
  /** When time runs out; none without a clock. */
  endsAt?: number;
}

/** A beat to see how a puzzle ended before the next one. */
const PAUSE_SOLVED = 250;
const PAUSE_MISSED = 700;

/** Runs a rush on a puzzle session: serves puzzle after puzzle, keeps score, and stops at the clock or the third miss. */
export class RushRun {
  private state: RushState = { status: 'idle', kind: '3', solved: 0, misses: 0 };
  private listeners = new Set<() => void>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private stopWatching = () => {};
  private setup = { level: 1500, exclude: [] as string[] };

  constructor(
    private readonly session: PuzzleSession,
    private readonly practice: Practice,
  ) {}

  readonly getState = (): RushState => this.state;
  readonly subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<RushState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  private later(fn: () => void, ms: number) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  readonly start = async (kind: RushKind, theme?: string) => {
    this.dispose();
    const id = String(Date.now());
    this.session.setLoading();
    this.set({ status: 'running', kind, theme, id, solved: 0, misses: 0, endsAt: undefined });
    this.setup = await this.practice.rushSetup();
    if (this.state.id !== id || this.state.status !== 'running') return;
    this.stopWatching = this.watch();
    if (!(await this.next())) return;
    // The clock starts with the first puzzle, not while it is being found.
    const ms = rushMs(kind);
    if (ms === undefined) return;
    this.set({ endsAt: Date.now() + ms });
    this.later(this.stop, ms);
  };

  /** Count each puzzle as it ends, and move on. */
  private watch(): () => void {
    let counted: unknown;
    return this.session.subscribe(() => {
      const { status, puzzle } = this.session.getState();
      if (this.state.status !== 'running' || puzzle === counted || (status !== 'solved' && status !== 'failed')) return;
      counted = puzzle;
      const missed = status === 'failed';
      this.set(missed ? { misses: this.state.misses + 1 } : { solved: this.state.solved + 1 });
      this.later(() => void (this.state.misses >= RUSH_MISSES ? this.stop() : this.next()), missed ? PAUSE_MISSED : PAUSE_SOLVED);
    });
  }

  private async next(): Promise<boolean> {
    const { id, kind, theme, solved } = this.state;
    const pick = await this.practice.rush({ id: id!, kind, ...(theme ? { theme } : {}) }, solved, this.setup.level, this.setup.exclude).catch(() => null);
    if (this.state.id !== id || this.state.status !== 'running') return false;
    if (!pick) {
      this.stop();
      return false;
    }
    this.setup.exclude = [pick.puzzle.id, ...this.setup.exclude].slice(0, 3000);
    this.session.start(pick.puzzle, pick.opts);
    return true;
  }

  /** End now; the puzzle on the board doesn't count. */
  readonly stop = () => {
    if (this.state.status !== 'running') return;
    this.dispose();
    this.session.reset();
    this.set({ status: 'over', endsAt: undefined });
  };

  /** Back to choosing. */
  readonly clear = () => {
    this.dispose();
    if (this.state.status === 'running') this.session.reset();
    this.set({ status: 'idle', solved: 0, misses: 0, endsAt: undefined });
  };

  readonly dispose = () => {
    this.stopWatching();
    this.stopWatching = () => {};
    this.timers.forEach(clearTimeout);
    this.timers.clear();
  };
}
