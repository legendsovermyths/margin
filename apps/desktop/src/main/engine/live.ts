import { cpus } from 'node:os';
import type { WebContents } from 'electron';
import { IPC, type LiveEvent, type LiveRequest, type PlayRequest } from '@shared/ipc';
import type { Color, EngineLine } from '@margin/core/types';
import { parseBestMove, parseInfoLine, toWhiteLine, type UciInfo } from '@margin/core/uci/parse';
import { terminalEval } from '@margin/core/uci/terminal';
import { UciProcess } from './process';

/**
 * Interactive engines for the analysis board: one multi-threaded process for
 * infinite analysis (streams lines as they deepen) and one for playing moves at
 * a chosen strength. Neither shares state with the review pool.
 */
export class LiveEngines {
  private live: UciProcess | null = null;
  private liveMultipv = 0;
  private current: { id: string; target: WebContents } | null = null;
  private searching = false;
  private stopped: Promise<void> = Promise.resolve();
  private player: UciProcess | null = null;
  private playerElo: number | null | undefined = undefined;
  private chain: Promise<void> = Promise.resolve();
  private playChain: Promise<unknown> = Promise.resolve();

  constructor(private readonly pathOf: () => string | undefined) {}

  shutdown(): void {
    this.live?.quit();
    this.player?.quit();
    this.live = null;
    this.player = null;
    this.searching = false;
  }

  private async ensureLive(): Promise<UciProcess> {
    if (this.live?.alive) return this.live;
    const path = this.pathOf();
    if (!path) throw new Error('Engine is not configured');
    const p = new UciProcess(path);
    await p.start();
    await p.setOptions({ Threads: Math.max(1, cpus().length - 2), Hash: 256, UCI_ShowWDL: 'true' });
    this.live = p;
    this.liveMultipv = 0;
    p.onExit(() => {
      if (this.live === p) this.live = null;
      this.searching = false;
    });
    return p;
  }

  async stop(): Promise<void> {
    this.current = null;
    if (this.live?.alive && this.searching) {
      this.live.send('stop');
      await this.stopped;
    }
  }

  /** Requests are serialised so a fast burst of positions can't interleave two searches. */
  start(req: LiveRequest, target: WebContents): Promise<void> {
    const next = this.chain.then(() => this.startNow(req, target));
    this.chain = next.catch(() => undefined);
    return next;
  }

  stopLive(): Promise<void> {
    const next = this.chain.then(() => this.stop());
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async startNow(req: LiveRequest, target: WebContents): Promise<void> {
    await this.stop();
    const term = terminalEval(req.fen);
    if (term) {
      const ev: LiveEvent = { id: req.id, fen: req.fen, depth: 0, lines: term.lines, terminal: term.terminal, done: true };
      if (!target.isDestroyed()) target.send(IPC.engineLive, ev);
      return;
    }
    const p = await this.ensureLive();
    if (this.liveMultipv !== req.multipv) {
      await p.setOptions({ MultiPV: req.multipv });
      this.liveMultipv = req.multipv;
    }
    const stm: Color = req.fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const byPv = new Map<number, UciInfo>();
    const session = { id: req.id, target };
    this.current = session;
    let lastSent = 0;
    let depth = 0;
    let nodes = 0;
    let nps = 0;
    let pending: NodeJS.Timeout | null = null;

    const emit = (done = false) => {
      pending = null;
      if (this.current !== session && !done) return;
      if (target.isDestroyed()) return;
      const top = byPv.get(1);
      if (!top) return;
      const lines: EngineLine[] = [...byPv.values()]
        .filter((i) => (i.depth ?? 0) >= (top.depth ?? 0) - 1)
        .sort((a, b) => a.multipv - b.multipv)
        .slice(0, req.multipv)
        .map((i, k) => toWhiteLine(i, stm, k + 1));
      const ev: LiveEvent = { id: req.id, fen: req.fen, depth, nodes, nps, lines, done };
      target.send(IPC.engineLive, ev);
      lastSent = Date.now();
    };

    let resolveStopped!: () => void;
    this.stopped = new Promise((r) => (resolveStopped = r));
    const off = p.onLine((line) => {
      if (line.startsWith('info')) {
        const info = parseInfoLine(line);
        if (!info || info.bound || !info.pv.length) return;
        depth = Math.max(depth, info.depth ?? 0);
        nodes = info.nodes ?? nodes;
        nps = info.nps ?? nps;
        const prev = byPv.get(info.multipv);
        if (!prev || (prev.depth ?? 0) <= (info.depth ?? 0)) byPv.set(info.multipv, info);
        if (Date.now() - lastSent > 150) emit();
        else if (!pending) pending = setTimeout(() => emit(), 150);
        if (req.maxDepth && depth >= req.maxDepth && info.multipv === req.multipv) p.send('stop');
        return;
      }
      if (parseBestMove(line)) {
        off();
        if (pending) clearTimeout(pending);
        emit(true);
        this.searching = false;
        resolveStopped();
      }
    });
    this.searching = true;
    p.send(`position fen ${req.fen}`);
    p.send('go infinite');
  }

  /** Best move for the practice opponent at a given strength (null = full strength). */
  play(req: PlayRequest): Promise<string | null> {
    const next = this.playChain.then(() => this.playNow(req));
    this.playChain = next.catch(() => undefined);
    return next;
  }

  private async playNow(req: PlayRequest): Promise<string | null> {
    const path = this.pathOf();
    if (!path) throw new Error('Engine is not configured');
    if (!this.player?.alive) {
      this.player = new UciProcess(path);
      await this.player.start();
      await this.player.setOptions({ Threads: 2, Hash: 64 });
      this.playerElo = undefined;
    }
    const p = this.player;
    if (this.playerElo !== req.elo) {
      if (req.elo === null) await p.setOptions({ UCI_LimitStrength: 'false', 'Skill Level': 20 });
      else await p.setOptions({ UCI_LimitStrength: 'true', UCI_Elo: Math.max(1320, Math.min(3190, req.elo)) });
      this.playerElo = req.elo;
    }
    const ev = await p.search(req.fen, { movetimeMs: req.movetimeMs }, 1, { engine: 'stockfish', version: '' });
    return ev.lines[0]?.pvUci[0] ?? null;
  }
}
