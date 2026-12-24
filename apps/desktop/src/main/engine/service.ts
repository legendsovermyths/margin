import type { WebContents } from 'electron';
import { IPC, type AnalyseJob, type EngineJobDoneEvent, type EngineProgressEvent, type EngineResultEvent } from '@shared/ipc';
import type { EngineStatus } from '@margin/core/types';
import { REVIEW_ENGINE_OPTIONS, runAnalyseJob } from '@margin/core/engine/jobs';
import { findCandidates, validateEngine } from './locator';
import { UciProcess } from './process';
import type { SettingsStore } from '../settings/store';

/** A FIFO job queue with its own engines. */
interface Lane {
  queue: { job: AnalyseJob; target: WebContents }[];
  pool: UciProcess[];
  configuredFor: string;
  current: { job: AnalyseJob; cancelled: boolean } | null;
  pumping: boolean;
  size(): number;
}

const lane = (size: () => number): Lane => ({ queue: [], pool: [], configuredFor: '', current: null, pumping: false, size });

/** Engines for quick jobs: enough for a puzzle's two positions at once. */
const QUICK_ENGINES = 2;

/**
 * Owns the pools of single-threaded Stockfish processes and their job queues:
 * one for reviews, and a small one for quick jobs, so a puzzle's explanation
 * never waits for a game being reviewed.
 *
 * Each position is searched by one single-threaded process after
 * `ucinewgame` with a fixed node budget, which makes every evaluation
 * reproducible: re-analysing a game gives the same classifications. Throughput
 * comes from running one process per core in parallel. Results stream to the
 * requesting renderer as they complete (in any order).
 */
export class EngineService {
  private status: EngineStatus = { state: 'missing' };
  private readonly reviews: Lane;
  private readonly quick: Lane;

  constructor(private readonly settings: SettingsStore) {
    this.reviews = lane(() => Math.max(1, this.settings.get().engineThreads));
    this.quick = lane(() => QUICK_ENGINES);
  }

  getStatus(): EngineStatus {
    return this.status;
  }

  /** Validate the configured path, or auto-detect a binary. */
  async detect(): Promise<EngineStatus> {
    const configured = this.settings.get().enginePath;
    const candidates = await findCandidates(configured);
    let lastError: string | undefined;
    for (const path of candidates) {
      try {
        const id = await validateEngine(path);
        this.useBinary(path, id.name, id.version);
        return this.status;
      } catch (e) {
        lastError = (e as Error).message;
      }
    }
    this.status = candidates.length
      ? { state: 'error', path: candidates[0], message: lastError }
      : { state: 'missing', message: configured ? `No engine found at ${configured}` : 'Stockfish was not found in the usual locations.' };
    return this.status;
  }

  async setBinary(path: string): Promise<EngineStatus> {
    try {
      const id = await validateEngine(path);
      this.useBinary(path, id.name, id.version);
    } catch (e) {
      this.status = { state: 'error', path, message: (e as Error).message };
    }
    return this.status;
  }

  private useBinary(path: string, name: string, version: string): void {
    if (this.settings.get().enginePath !== path) this.settings.set({ enginePath: path });
    if (this.status.path !== path) this.shutdown();
    this.status = { state: 'ready', path, name, version };
  }

  enqueue(job: AnalyseJob, target: WebContents): void {
    const l = job.quick ? this.quick : this.reviews;
    l.queue.push({ job, target });
    void this.pump(l);
  }

  cancel(jobId: string): void {
    for (const l of [this.reviews, this.quick]) {
      l.queue = l.queue.filter((q) => {
        if (q.job.jobId !== jobId) return true;
        this.emitDone(q.target, { jobId, status: 'cancelled' });
        return false;
      });
      if (l.current?.job.jobId === jobId) {
        l.current.cancelled = true;
        for (const p of l.pool) p.stopSearch();
      }
    }
  }

  cancelAllFor(target: WebContents): void {
    for (const l of [this.reviews, this.quick]) {
      for (const q of l.queue.filter((x) => x.target === target)) this.cancel(q.job.jobId);
      if (l.current) this.cancel(l.current.job.jobId);
    }
  }

  shutdown(): void {
    this.stop(this.reviews);
    this.stop(this.quick);
  }

  private stop(l: Lane): void {
    for (const p of l.pool) p.quit();
    l.pool = [];
    l.configuredFor = '';
  }

  private async startWorker(path: string, multipv: number): Promise<UciProcess> {
    const proc = new UciProcess(path);
    await proc.start();
    await proc.setOptions({ ...REVIEW_ENGINE_OPTIONS, MultiPV: multipv });
    return proc;
  }

  private async ensurePool(l: Lane, multipv: number): Promise<UciProcess[]> {
    if (this.status.state !== 'ready' || !this.status.path) throw new Error('Engine is not configured');
    const { path } = this.status;
    const size = l.size();
    const engines = `${path}|${size}`;
    const key = `${engines}|${multipv}`;
    if (l.pool.length === size && l.pool.every((p) => p.alive)) {
      if (l.configuredFor === key) return l.pool;
      if (l.configuredFor.startsWith(`${engines}|`)) {
        await Promise.all(l.pool.map((p) => p.setOptions({ MultiPV: multipv })));
        l.configuredFor = key;
        return l.pool;
      }
    }
    this.stop(l);
    l.pool = await Promise.all(Array.from({ length: size }, () => this.startWorker(path, multipv)));
    l.configuredFor = key;
    return l.pool;
  }

  private async pump(l: Lane): Promise<void> {
    if (l.pumping) return;
    l.pumping = true;
    try {
      while (l.queue.length) {
        const { job, target } = l.queue.shift()!;
        if (target.isDestroyed()) continue;
        const running = { job, cancelled: false };
        l.current = running;
        try {
          await this.runJob(l, running, target);
          this.emitDone(target, { jobId: job.jobId, status: running.cancelled ? 'cancelled' : 'done' });
        } catch (e) {
          this.stop(l);
          this.emitDone(target, { jobId: job.jobId, status: 'error', message: (e as Error).message });
        } finally {
          l.current = null;
        }
      }
    } finally {
      l.pumping = false;
    }
  }

  private async runJob(l: Lane, running: { job: AnalyseJob; cancelled: boolean }, target: WebContents): Promise<void> {
    const { job } = running;
    const pool = await this.ensurePool(l, job.multipv);
    const meta = { engine: 'stockfish', version: this.status.version ?? 'unknown' };
    await runAnalyseJob(pool, job, meta, {
      cancelled: () => running.cancelled || target.isDestroyed(),
      onResult: (index, ev, progress) => {
        const result: EngineResultEvent = { jobId: job.jobId, index, fenKey: job.positions[index]!.fenKey, eval: ev };
        target.send(IPC.engineResult, result);
        target.send(IPC.engineProgress, { jobId: job.jobId, ...progress } satisfies EngineProgressEvent);
      },
      restart: () => this.startWorker(this.status.path!, job.multipv),
    });
  }

  private emitDone(target: WebContents, e: EngineJobDoneEvent): void {
    if (!target.isDestroyed()) target.send(IPC.engineJobDone, e);
  }
}
