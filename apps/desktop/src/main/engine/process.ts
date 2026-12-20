import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Color, EngineEval, EngineLimits } from '@margin/core/types';
import { SearchCollector, parseBestMove, parseIdName } from '@margin/core/uci/parse';

export interface EngineId {
  name: string;
  version: string;
}

/** One Stockfish (or any UCI engine) child process. Serves one search at a time. */
export class UciProcess {
  private child: ChildProcessWithoutNullStreams | null = null;
  private listeners = new Set<(line: string) => void>();
  private exitHandlers = new Set<(code: number | null) => void>();
  id: EngineId = { name: 'unknown', version: 'unknown' };

  constructor(private readonly path: string) {}

  get alive(): boolean {
    return this.child !== null && this.child.exitCode === null;
  }

  async start(timeoutMs = 5000): Promise<EngineId> {
    const child = spawn(this.path, [], { stdio: 'pipe' });
    this.child = child;
    const rl = createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      for (const l of [...this.listeners]) l(line);
    });
    child.on('exit', (code) => {
      this.child = null;
      for (const h of [...this.exitHandlers]) h(code);
    });
    const spawnError = new Promise<never>((_, reject) => child.once('error', reject));
    const handshake = this.waitFor(
      (line) => {
        const id = parseIdName(line);
        if (id) this.id = id;
        return line.trim() === 'uciok';
      },
      timeoutMs,
      'uci handshake',
    );
    this.send('uci');
    await Promise.race([handshake, spawnError]);
    return this.id;
  }

  /** Subscribe to every stdout line. */
  onLine(cb: (line: string) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  onExit(h: (code: number | null) => void): () => void {
    this.exitHandlers.add(h);
    return () => this.exitHandlers.delete(h);
  }

  send(cmd: string): void {
    if (!this.child) throw new Error('Engine process is not running');
    this.child.stdin.write(`${cmd}\n`);
  }

  async setOptions(options: Record<string, string | number | boolean>): Promise<void> {
    for (const [name, value] of Object.entries(options)) this.send(`setoption name ${name} value ${value}`);
    await this.isReady();
  }

  async isReady(timeoutMs = 10_000): Promise<void> {
    const p = this.waitFor((l) => l.trim() === 'readyok', timeoutMs, 'isready');
    this.send('isready');
    await p;
  }

  async newGame(): Promise<void> {
    this.send('ucinewgame');
    await this.isReady();
  }

  /** Run one search. `onInfo` receives the node rate as lines arrive. */
  search(
    fen: string,
    limits: EngineLimits,
    multipv: number,
    meta: { engine: string; version: string },
    onNps?: (nps: number) => void,
  ): Promise<EngineEval> {
    const stm: Color = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const collector = new SearchCollector(stm);
    return new Promise<EngineEval>((resolve, reject) => {
      const offExit = this.onExit((code) => {
        this.listeners.delete(listener);
        reject(new Error(`Engine exited during search (code ${code})`));
      });
      const listener = (line: string) => {
        if (line.startsWith('info')) {
          const info = collector.push(line);
          if (info?.nps && onNps) onNps(info.nps);
          return;
        }
        if (parseBestMove(line)) {
          this.listeners.delete(listener);
          offExit();
          resolve(collector.finish({ ...meta, limits, multipv }));
        }
      };
      this.listeners.add(listener);
      try {
        this.send(`position fen ${fen}`);
        const parts = ['go'];
        if (limits.nodes) parts.push('nodes', String(limits.nodes));
        if (limits.depth) parts.push('depth', String(limits.depth));
        if (limits.movetimeMs) parts.push('movetime', String(limits.movetimeMs));
        if (parts.length === 1) parts.push('depth', '18');
        this.send(parts.join(' '));
      } catch (e) {
        this.listeners.delete(listener);
        offExit();
        reject(e);
      }
    });
  }

  stopSearch(): void {
    if (this.alive) this.send('stop');
  }

  quit(): void {
    if (!this.child) return;
    try {
      this.send('quit');
    } catch {
      /* already gone */
    }
    const c = this.child;
    setTimeout(() => {
      if (c.exitCode === null) c.kill();
    }, 500);
    this.child = null;
  }

  private waitFor(pred: (line: string) => boolean, timeoutMs: number, what: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(l);
        reject(new Error(`Timed out waiting for ${what}`));
      }, timeoutMs);
      const l = (line: string) => {
        if (pred(line)) {
          clearTimeout(timer);
          this.listeners.delete(l);
          resolve();
        }
      };
      this.listeners.add(l);
    });
  }
}
