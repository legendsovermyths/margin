import type { WebContents } from 'electron';
import { IPC, type AnalyseJob, type EngineJobDoneEvent, type EngineProgressEvent, type EngineResultEvent } from '@shared/ipc';
import type { EngineStatus } from '@margin/core/types';
import { runAnalyseJob } from '@margin/core/engine/jobs';
import { findCandidates, validateEngine } from './locator';
import { UciProcess } from './process';
import type { SettingsStore } from '../settings/store';

interface RunningJob {
  job: AnalyseJob;
  cancelled: boolean;
}

/**
 * Owns a pool of single-threaded Stockfish processes and a FIFO job queue.
 *
 * Each position is searched by one single-threaded process after
 * `ucinewgame` with a fixed node budget, which makes every evaluation
 * reproducible: re-analysing a game gives the same classifications. Throughput
 * comes from running one process per core in parallel. Results stream to the
 * requesting renderer as they complete (in any order).
 */
export class EngineService {
  private status: EngineStatus = { state: 'missing' };
  private pool: UciProcess[] = [];
  private configuredFor = '';
  private queue: { job: AnalyseJob; target: WebContents }[] = [];
  private current: RunningJob | null = null;
  private pumping = false;

  constructor(private readonly settings: SettingsStore) {}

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
    this.status = configured
      ? { state: 'error', path: configured, message: lastError ?? `No engine found at ${configured}` }
      : { state: 'missing', message: lastError ?? 'Stockfish was not found in the usual locations.' };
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
    this.queue.push({ job, target });
    void this.pump();
  }

  cancel(jobId: string): void {
    this.queue = this.queue.filter((q) => {
      if (q.job.jobId !== jobId) return true;
      this.emitDone(q.target, { jobId, status: 'cancelled' });
      return false;
    });
    if (this.current?.job.jobId === jobId) {
      this.current.cancelled = true;
      for (const p of this.pool) p.stopSearch();
    }
  }

  cancelAllFor(target: WebContents): void {
    for (const q of this.queue.filter((x) => x.target === target)) this.cancel(q.job.jobId);
    if (this.current) this.cancel(this.current.job.jobId);
  }

  shutdown(): void {
    for (const p of this.pool) p.quit();
    this.pool = [];
    this.configuredFor = '';
  }

  private async startWorker(path: string, hashMb: number, multipv: number): Promise<UciProcess> {
    const proc = new UciProcess(path);
    await proc.start();
    await proc.setOptions({ Threads: 1, Hash: hashMb, MultiPV: multipv, UCI_ShowWDL: 'true' });
    return proc;
  }

  private async ensurePool(multipv: number): Promise<UciProcess[]> {
    if (this.status.state !== 'ready' || !this.status.path) throw new Error('Engine is not configured');
    const s = this.settings.get();
    const size = Math.max(1, s.engineThreads);
    const hashMb = Math.max(16, Math.min(256, Math.floor(s.engineHashMb / size)));
    const key = `${this.status.path}|${size}|${hashMb}|${multipv}`;
    if (this.configuredFor === key && this.pool.length === size && this.pool.every((p) => p.alive)) return this.pool;
    this.shutdown();
    const path = this.status.path;
    this.pool = await Promise.all(Array.from({ length: size }, () => this.startWorker(path, hashMb, multipv)));
    this.configuredFor = key;
    return this.pool;
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queue.length) {
        const { job, target } = this.queue.shift()!;
        if (target.isDestroyed()) continue;
        const running: RunningJob = { job, cancelled: false };
        this.current = running;
        try {
          await this.runJob(running, target);
          this.emitDone(target, { jobId: job.jobId, status: running.cancelled ? 'cancelled' : 'done' });
        } catch (e) {
          this.shutdown();
          this.emitDone(target, { jobId: job.jobId, status: 'error', message: (e as Error).message });
        } finally {
          this.current = null;
        }
      }
    } finally {
      this.pumping = false;
    }
  }

  private async runJob(running: RunningJob, target: WebContents): Promise<void> {
    const { job } = running;
    const pool = await this.ensurePool(job.multipv);
    const meta = { engine: 'stockfish', version: this.status.version ?? 'unknown' };
    await runAnalyseJob(pool, job, meta, {
      cancelled: () => running.cancelled || target.isDestroyed(),
      onResult: (index, ev, progress) => {
        const result: EngineResultEvent = { jobId: job.jobId, index, fenKey: job.positions[index]!.fenKey, eval: ev };
        target.send(IPC.engineResult, result);
        target.send(IPC.engineProgress, { jobId: job.jobId, ...progress } satisfies EngineProgressEvent);
      },
      restart: () => {
        const s = this.settings.get();
        return this.startWorker(this.status.path!, Math.max(16, Math.floor(s.engineHashMb / pool.length)), job.multipv);
      },
    });
  }

  private emitDone(target: WebContents, e: EngineJobDoneEvent): void {
    if (!target.isDestroyed()) target.send(IPC.engineJobDone, e);
  }
}
