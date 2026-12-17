import type { WebContents } from 'electron';
import { IPC, type AnalyseJob, type EngineJobDoneEvent, type EngineProgressEvent, type EngineResultEvent } from '@shared/ipc';
import type { EngineStatus } from '@shared/types';
import { terminalEval } from '@core/uci/terminal';
import { findCandidates, validateEngine } from './locator';
import { UciProcess } from './process';
import type { SettingsStore } from '../settings/store';

interface RunningJob {
  job: AnalyseJob;
  cancelled: boolean;
}

/**
 * Owns the engine process and a FIFO job queue. Results stream to the
 * requesting renderer as they complete.
 */
export class EngineService {
  private status: EngineStatus = { state: 'missing' };
  private proc: UciProcess | null = null;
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
      this.proc?.stopSearch();
    }
  }

  cancelAllFor(target: WebContents): void {
    for (const q of this.queue.filter((x) => x.target === target)) this.cancel(q.job.jobId);
    if (this.current) this.cancel(this.current.job.jobId);
  }

  shutdown(): void {
    this.proc?.quit();
    this.proc = null;
    this.configuredFor = '';
  }

  private async ensureProcess(): Promise<UciProcess> {
    if (this.status.state !== 'ready' || !this.status.path) throw new Error('Engine is not configured');
    const s = this.settings.get();
    const key = `${this.status.path}|${s.engineThreads}|${s.engineHashMb}`;
    if (this.proc?.alive && this.configuredFor === key) return this.proc;
    this.shutdown();
    const proc = new UciProcess(this.status.path);
    await proc.start();
    await proc.setOptions({
      Threads: s.engineThreads,
      Hash: s.engineHashMb,
      MultiPV: 3,
      UCI_ShowWDL: 'true',
    });
    this.proc = proc;
    this.configuredFor = key;
    return proc;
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
    const total = job.positions.length;
    let proc = await this.ensureProcess();
    await proc.setOptions({ MultiPV: job.multipv });
    await proc.newGame();
    const meta = { engine: 'stockfish', version: this.status.version ?? 'unknown' };
    let lastNps: number | undefined;
    for (let index = 0; index < total; index++) {
      if (running.cancelled || target.isDestroyed()) return;
      const { fen, fenKey } = job.positions[index]!;
      let ev = terminalEval(fen);
      if (!ev) {
        try {
          ev = await proc.search(fen, job.limits, job.multipv, meta, (nps) => (lastNps = nps));
        } catch {
          if (running.cancelled) return;
          // The engine crashed: restart once and retry this position.
          this.shutdown();
          proc = await this.ensureProcess();
          await proc.setOptions({ MultiPV: job.multipv });
          ev = await proc.search(fen, job.limits, job.multipv, meta);
        }
      }
      if (running.cancelled) return;
      const result: EngineResultEvent = { jobId: job.jobId, index, fenKey, eval: ev };
      const progress: EngineProgressEvent = { jobId: job.jobId, done: index + 1, total, nps: lastNps };
      if (target.isDestroyed()) return;
      target.send(IPC.engineResult, result);
      target.send(IPC.engineProgress, progress);
    }
  }

  private emitDone(target: WebContents, e: EngineJobDoneEvent): void {
    if (!target.isDestroyed()) target.send(IPC.engineJobDone, e);
  }
}
