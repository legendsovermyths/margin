import type { UciTransport } from '@margin/core/uci/session';
import * as Stockfish from '../../modules/margin-stockfish';

const inUse = new Set<number>();

/**
 * One of the Stockfish engines compiled into the app (iOS can't spawn
 * processes). Engines are numbered; each runs its own UCI loop on its own
 * thread and they share the neural network.
 */
export class NativeTransport implements UciTransport {
  private lines = new Set<(line: string) => void>();
  private exits = new Set<(code: number | null) => void>();
  private sub: { remove(): void } | null = null;
  private readonly engine: Stockfish.UciEngine;
  alive = false;

  constructor(readonly instance: number) {
    this.engine = Stockfish.engine(instance);
  }

  async open(): Promise<void> {
    if (inUse.has(this.instance)) throw new Error(`Engine ${this.instance} is already in use`);
    inUse.add(this.instance);
    this.sub = this.engine.addOutputListener((batch) => {
      for (const line of batch) for (const l of [...this.lines]) l(line);
    });
    try {
      await this.engine.start();
    } catch (e) {
      this.release();
      throw e;
    }
    this.alive = true;
  }

  send(line: string): void {
    if (!this.alive) throw new Error('Engine is not running');
    this.engine.send(line);
  }

  onLine(cb: (line: string) => void): () => void {
    this.lines.add(cb);
    return () => this.lines.delete(cb);
  }

  onExit(cb: (code: number | null) => void): () => void {
    this.exits.add(cb);
    return () => this.exits.delete(cb);
  }

  close(): void {
    if (!this.alive) return;
    this.alive = false;
    void this.engine.quit().finally(() => {
      this.release();
      for (const h of [...this.exits]) h(0);
    });
  }

  private release(): void {
    this.sub?.remove();
    this.sub = null;
    inUse.delete(this.instance);
  }
}

/** Engine numbers 0 ..< reviewPoolSize() serve reviews; the next one is the analysis board's. */
export function reviewPoolSize(): number {
  const { totalCores } = Stockfish.deviceInfo();
  // About 60 MB per engine. Six covers every iPhone's cores; iPads have more memory but rarely need more.
  return Math.max(1, Math.min(totalCores - 1, 6, Stockfish.maxInstances - 1));
}

export const deviceInfo = Stockfish.deviceInfo;
export const memoryUsageMb = Stockfish.memoryUsageMb;

/**
 * Which engine serves what. Engines 0 ..< reviewPoolSize() review games; each
 * interactive feature has its own engine after them, so features never share
 * a search.
 */
export const engineSlot = {
  /** Exploring variations and retrying mistakes in Review. */
  explore: () => reviewPoolSize(),
  /** Tactics: checking alternative answers and extending puzzles from your games. */
  tactics: () => reviewPoolSize() + 1,
  /** The analysis board's infinite analysis. */
  analysis: () => reviewPoolSize() + 2,
  /** The analysis board's practice opponent. */
  player: () => reviewPoolSize() + 3,
  /**
   * Single positions judged exactly like a review (Retry): the review's options and
   * node budget give the same evaluation as the review pool, without waiting for it.
   */
  check: () => reviewPoolSize() + 4,
} as const;
