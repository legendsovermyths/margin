import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { REVIEW_ENGINE_OPTIONS } from '../engine/jobs';
import type { EvalPosition } from '../engine/requests';
import type { EngineEval } from '../types';
import { SearchCollector, parseBestMove } from '../uci/parse';
import { UciSession, type UciTransport } from '../uci/session';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const BIN = process.env.STOCKFISH_PATH ?? '/opt/homebrew/bin/stockfish';

class ChildTransport implements UciTransport {
  private child?: ChildProcessWithoutNullStreams;
  private lines = new Set<(line: string) => void>();
  private exits = new Set<(code: number | null) => void>();
  alive = false;

  open(): Promise<void> {
    const child = spawn(BIN, [], { stdio: 'pipe' });
    this.child = child;
    createInterface({ input: child.stdout }).on('line', (l) => this.lines.forEach((f) => f(l)));
    child.on('exit', (code) => {
      this.alive = false;
      this.exits.forEach((f) => f(code));
    });
    return new Promise((res, rej) => {
      child.once('spawn', () => {
        this.alive = true;
        res();
      });
      child.once('error', rej);
    });
  }
  send(line: string) {
    this.child!.stdin.write(`${line}\n`);
  }
  onLine(cb: (line: string) => void) {
    this.lines.add(cb);
    return () => this.lines.delete(cb);
  }
  onExit(cb: (code: number | null) => void) {
    this.exits.add(cb);
    return () => this.exits.delete(cb);
  }
  close() {
    this.child?.stdin.write('quit\n');
  }
}

export interface Search {
  /** Arguments of the UCI `position` command: "fen <fen>", with "moves …" when history matters. */
  position: string;
  nodes: number;
  multipv: number;
  searchmoves?: string[];
}

/** A position as the apps ask Stockfish about it. */
export const positionSearch = (p: EvalPosition, nodes: number, multipv = 3): Search => ({ position: p.position ?? `fen ${p.fen}`, nodes, multipv, searchmoves: p.only });

export const fenSearch = (fen: string, nodes: number, multipv = 3): Search => ({ position: `fen ${fen}`, nodes, multipv });

/** Side to move once the position command's moves are played. */
function sideToMove(position: string): 'w' | 'b' {
  const [fen, moves] = position.slice(4).split(' moves ');
  const white = (fen!.split(' ')[1] === 'w') === ((moves ? moves.split(' ').length : 0) % 2 === 0);
  return white ? 'w' : 'b';
}

/**
 * Searches with the review's engine options, one fresh hash per position, and
 * every result kept on disk: a bench run only searches what changed.
 */
export class BenchEngine {
  private readonly cache = new Map<string, EngineEval>();
  private pool: UciSession[] = [];
  private readonly file: string;
  searched = 0;

  constructor(
    cacheFile = resolve(HERE, '.cache/evals.jsonl'),
    private readonly size = Number(process.env.BENCH_WORKERS) || 12,
  ) {
    this.file = cacheFile;
    mkdirSync(dirname(cacheFile), { recursive: true });
    if (existsSync(cacheFile)) {
      for (const l of readFileSync(cacheFile, 'utf8').split('\n')) {
        if (!l) continue;
        const [k, v] = JSON.parse(l) as [string, EngineEval];
        this.cache.set(k, v);
      }
    }
  }

  static key(s: Search): string {
    return `position ${s.position}|${s.nodes}|${s.multipv}|${(s.searchmoves ?? []).join(',')}`;
  }

  peek(s: Search): EngineEval | undefined {
    return this.cache.get(BenchEngine.key(s));
  }

  private async start(): Promise<UciSession[]> {
    if (!this.pool.length) {
      this.pool = await Promise.all(
        Array.from({ length: this.size }, async () => {
          const s = new UciSession(new ChildTransport());
          await s.start(20_000);
          await s.setOptions({ ...REVIEW_ENGINE_OPTIONS });
          return s;
        }),
      );
    }
    return this.pool;
  }

  async run(searches: Search[], label = ''): Promise<EngineEval[]> {
    const todo = new Map(searches.filter((s) => !this.peek(s)).map((s) => [BenchEngine.key(s), s]));
    const jobs = [...todo.entries()];
    if (jobs.length) {
      const pool = await this.start();
      const t0 = Date.now();
      let next = 0;
      let done = 0;
      await Promise.all(
        pool.map(async (w) => {
          for (let i = next++; i < jobs.length; i = next++) {
            const [k, s] = jobs[i]!;
            await w.newGame();
            const ev = await this.search(w, s);
            this.cache.set(k, ev);
            this.searched++;
            appendFileSync(this.file, `${JSON.stringify([k, ev])}\n`);
            if (++done % 200 === 0 && label) console.error(`  ${label}: ${done}/${jobs.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
          }
        }),
      );
    }
    return searches.map((s) => this.peek(s)!);
  }

  private search(w: UciSession, s: Search): Promise<EngineEval> {
    const collector = new SearchCollector(sideToMove(s.position));
    return new Promise((res) => {
      const off = w.onLine((line) => {
        if (line.startsWith('info')) collector.push(line);
        else if (parseBestMove(line)) {
          off();
          res(collector.finish({ engine: 'stockfish', version: w.id.version, limits: { nodes: s.nodes }, multipv: s.multipv }));
        }
      });
      w.send(`setoption name MultiPV value ${s.multipv}`);
      w.send(`position ${s.position}`);
      w.send(`go nodes ${s.nodes}${s.searchmoves?.length ? ` searchmoves ${s.searchmoves.join(' ')}` : ''}`);
    });
  }

  quit() {
    this.pool.forEach((p) => p.quit());
    this.pool = [];
  }
}
