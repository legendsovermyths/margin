import { cpus } from 'node:os';
import type { WebContents } from 'electron';
import { IPC, type LiveRequest, type PlayRequest } from '@shared/ipc';
import { LiveEngines as CoreLiveEngines } from '@margin/core/engine/live';
import { UciProcess } from './process';

/**
 * The analysis board's engines: a multi-threaded process for infinite analysis
 * and a separate one for the practice opponent. Neither shares state with the
 * review pool.
 */
export class LiveEngines {
  private readonly engines: CoreLiveEngines;

  constructor(pathOf: () => string | undefined, hashMb: () => number = () => 256) {
    const startEngine = async (options: Record<string, string | number>) => {
      const path = pathOf();
      if (!path) throw new Error('Engine is not configured');
      const p = new UciProcess(path);
      await p.start();
      await p.setOptions(options);
      return p;
    };
    this.engines = new CoreLiveEngines({
      analyser: () => startEngine({ Threads: Math.max(1, cpus().length - 2), Hash: Math.max(16, Math.min(8192, hashMb())), UCI_ShowWDL: 'true' }),
      player: () => startEngine({ Threads: 2, Hash: 64 }),
    });
  }

  start(req: LiveRequest, target: WebContents): Promise<void> {
    return this.engines.start(req, (e) => {
      if (!target.isDestroyed()) target.send(IPC.engineLive, e);
    });
  }

  stopLive(): Promise<void> {
    return this.engines.stopLive();
  }

  play(req: PlayRequest): Promise<string | null> {
    return this.engines.play(req);
  }

  shutdown(): void {
    this.engines.shutdown();
  }
}
