import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { UciSession, type UciTransport } from '@margin/core/uci/session';

export type { EngineId } from '@margin/core/uci/session';

/** A UCI engine binary run as a child process. */
export class ChildTransport implements UciTransport {
  private child: ChildProcessWithoutNullStreams | null = null;
  private lines = new Set<(line: string) => void>();
  private exits = new Set<(code: number | null) => void>();

  constructor(private readonly path: string) {}

  get alive(): boolean {
    return this.child !== null && this.child.exitCode === null;
  }

  open(): Promise<void> {
    const child = spawn(this.path, [], { stdio: 'pipe' });
    this.child = child;
    createInterface({ input: child.stdout }).on('line', (line) => {
      for (const l of [...this.lines]) l(line);
    });
    child.on('exit', (code) => {
      if (this.child === child) this.child = null;
      for (const h of [...this.exits]) h(code);
    });
    return new Promise((resolve, reject) => {
      child.once('spawn', () => resolve());
      child.once('error', reject);
    });
  }

  send(line: string): void {
    if (!this.child) throw new Error('Engine process is not running');
    this.child.stdin.write(`${line}\n`);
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
    const c = this.child;
    if (!c) return;
    try {
      c.stdin.write('quit\n');
    } catch {
      /* already gone */
    }
    setTimeout(() => {
      if (c.exitCode === null) c.kill();
    }, 500);
    this.child = null;
  }
}

/** One Stockfish (or any UCI engine) child process. Serves one search at a time. */
export class UciProcess extends UciSession {
  constructor(path: string) {
    super(new ChildTransport(path));
  }
}
