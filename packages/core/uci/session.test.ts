import { describe, expect, it } from 'vitest';
import { UciSession, goCommand, type UciTransport } from './session';

/** A scripted engine: replies to each command with the given lines. */
class FakeTransport implements UciTransport {
  alive = false;
  sent: string[] = [];
  private lines = new Set<(l: string) => void>();
  private exits = new Set<(c: number | null) => void>();
  constructor(private readonly reply: (cmd: string) => string[]) {}
  async open() {
    this.alive = true;
  }
  send(cmd: string) {
    this.sent.push(cmd);
    const out = this.reply(cmd);
    queueMicrotask(() => out.forEach((l) => this.lines.forEach((cb) => cb(l))));
  }
  onLine(cb: (l: string) => void) {
    this.lines.add(cb);
    return () => this.lines.delete(cb);
  }
  onExit(cb: (c: number | null) => void) {
    this.exits.add(cb);
    return () => this.exits.delete(cb);
  }
  crash() {
    this.alive = false;
    this.exits.forEach((cb) => cb(null));
  }
  close() {
    this.alive = false;
  }
}

const engine = (cmd: string): string[] => {
  if (cmd === 'uci') return ['id name Stockfish 19', 'uciok'];
  if (cmd === 'isready') return ['readyok'];
  if (cmd.startsWith('go'))
    return [
      'info depth 12 seldepth 16 multipv 1 score cp 35 nodes 90000 nps 900000 pv e2e4 e7e5',
      'info depth 12 seldepth 15 multipv 2 score cp 20 nodes 90000 nps 900000 pv d2d4 d7d5',
      'bestmove e2e4 ponder e7e5',
    ];
  return [];
};

describe('UciSession', () => {
  it('handshakes, identifies the engine and runs a search', async () => {
    const t = new FakeTransport(engine);
    const s = new UciSession(t);
    expect(await s.start()).toEqual({ name: 'Stockfish 19', version: '19' });
    await s.newGame();
    const ev = await s.search('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', { nodes: 90000 }, 2, { engine: 'stockfish', version: '19' });
    expect(t.sent).toContain('go nodes 90000');
    expect(ev.depth).toBe(12);
    expect(ev.lines.map((l) => l.pvUci[0])).toEqual(['e2e4', 'd2d4']);
    expect(ev.lines[0]!.cpWhite).toBe(35);
  });

  it('sends the moves before the position when they matter', async () => {
    const t = new FakeTransport(engine);
    const s = new UciSession(t);
    await s.start();
    await s.search('8/8/8/8/8/8/k7/K7 w - - 4 3', { nodes: 1 }, 1, { engine: 'stockfish', version: '19' }, undefined, 'fen 8/8/8/8/8/8/k7/K7 w - - 0 1 moves a1b1');
    expect(t.sent).toContain('position fen 8/8/8/8/8/8/k7/K7 w - - 0 1 moves a1b1');
  });

  it('rejects a search when the engine dies', async () => {
    const t = new FakeTransport((cmd) => (cmd.startsWith('go') ? [] : engine(cmd)));
    const s = new UciSession(t);
    await s.start();
    const search = s.search('8/8/8/8/8/8/k7/K7 w - - 0 1', { nodes: 1000 }, 1, { engine: 'stockfish', version: '19' });
    t.crash();
    await expect(search).rejects.toThrow(/exited/);
  });

  it('builds go commands from limits', () => {
    expect(goCommand({ nodes: 1_000_000 })).toBe('go nodes 1000000');
    expect(goCommand({ movetimeMs: 500 })).toBe('go movetime 500');
    expect(goCommand({})).toBe('go depth 18');
  });
});
