import type { Color, EngineEval, EngineLimits } from '../types';
import { SearchCollector, parseBestMove, parseIdName } from './parse';

export interface EngineId {
  name: string;
  version: string;
}

/**
 * A line-based channel to one UCI engine. The desktop app spawns a process;
 * the phone runs Stockfish in-process behind a native module.
 */
export interface UciTransport {
  /** Start the engine; rejects if it can't be started. */
  open(): Promise<void>;
  send(line: string): void;
  onLine(cb: (line: string) => void): () => void;
  onExit(cb: (code: number | null) => void): () => void;
  readonly alive: boolean;
  /** Ask the engine to quit and release it. */
  close(): void;
}

/** One UCI engine. Serves one search at a time. */
/** How long the engine may take to answer. It is loading a 100 MB network, perhaps on a very busy machine; a crash is noticed at once. */
const ANSWER_MS = 30_000;

export class UciSession {
  private listeners = new Set<(line: string) => void>();
  private exitHandlers = new Set<(code: number | null) => void>();
  private offs: (() => void)[] = [];
  id: EngineId = { name: 'unknown', version: 'unknown' };

  constructor(private readonly transport: UciTransport) {}

  get alive(): boolean {
    return this.transport.alive;
  }

  async start(timeoutMs = ANSWER_MS): Promise<EngineId> {
    this.offs.push(
      this.transport.onLine((line) => {
        for (const l of [...this.listeners]) l(line);
      }),
      this.transport.onExit((code) => {
        for (const h of [...this.exitHandlers]) h(code);
      }),
    );
    await this.transport.open();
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
    await handshake;
    return this.id;
  }

  /** Subscribe to every output line. */
  onLine(cb: (line: string) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  onExit(h: (code: number | null) => void): () => void {
    this.exitHandlers.add(h);
    return () => this.exitHandlers.delete(h);
  }

  send(cmd: string): void {
    if (!this.transport.alive) throw new Error('Engine is not running');
    this.transport.send(cmd);
  }

  async setOptions(options: Record<string, string | number | boolean>): Promise<void> {
    for (const [name, value] of Object.entries(options)) this.send(`setoption name ${name} value ${value}`);
    await this.isReady();
  }

  async isReady(timeoutMs = ANSWER_MS): Promise<void> {
    const p = this.waitFor((l) => l.trim() === 'readyok', timeoutMs, 'isready');
    this.send('isready');
    await p;
  }

  async newGame(): Promise<void> {
    this.send('ucinewgame');
    await this.isReady();
  }

  /**
   * Run one search of `fen`. `onNps` receives the node rate as lines arrive.
   * `at.position` replaces the position command's arguments when the moves before matter (a repetition);
   * `at.only` restricts the search to those moves.
   */
  search(
    fen: string,
    limits: EngineLimits,
    multipv: number,
    meta: { engine: string; version: string },
    onNps?: (nps: number) => void,
    at: { position?: string; only?: readonly string[] } = {},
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
        this.send(`position ${at.position ?? `fen ${fen}`}`);
        // `searchmoves` takes the rest of the line, so it comes last.
        this.send(goCommand(limits) + (at.only?.length ? ` searchmoves ${at.only.join(' ')}` : ''));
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
    this.offs.forEach((off) => off());
    this.offs = [];
    this.transport.close();
  }

  private waitFor(pred: (line: string) => boolean, timeoutMs: number, what: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        this.listeners.delete(l);
        offExit();
      };
      const timer = setTimeout(() => {
        done();
        reject(new Error(`Timed out waiting for ${what}`));
      }, timeoutMs);
      const l = (line: string) => {
        if (pred(line)) {
          done();
          resolve();
        }
      };
      const offExit = this.onExit(() => {
        done();
        reject(new Error(`The engine stopped while waiting for ${what}`));
      });
      this.listeners.add(l);
    });
  }
}

export function goCommand(limits: EngineLimits): string {
  const parts = ['go'];
  if (limits.nodes) parts.push('nodes', String(limits.nodes));
  if (limits.depth) parts.push('depth', String(limits.depth));
  if (limits.movetimeMs) parts.push('movetime', String(limits.movetimeMs));
  if (parts.length === 1) parts.push('depth', '18');
  return parts.join(' ');
}
