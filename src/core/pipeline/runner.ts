import type { Game, Ply } from '@shared/types';
import type { PassRegistry } from './registry';
import type { AnnotationStore, PassServices, RunProgress } from './types';

export interface RunOptions {
  signal?: AbortSignal;
  onProgress?(p: RunProgress): void;
  /** Called after each pass completes (fresh or cached), e.g. to update the UI incrementally. */
  onPassDone?(passId: string, data: unknown, cached: boolean): void;
  /** Only run these passes (plus dependencies). */
  targets?: readonly string[];
  /** Ignore cached outputs for these passes (dependants re-run too). */
  force?: readonly string[];
}

export interface RunResult {
  outputs: Record<string, unknown>;
  ran: string[];
  cached: string[];
}

export class AbortError extends Error {
  constructor() {
    super('Analysis cancelled');
    this.name = 'AbortError';
  }
}

/**
 * Runs passes in dependency order. A pass is re-run when it has no stored
 * output, its stamp (version + cacheKey + upstream stamps) changed, or it was forced.
 */
export async function runPipeline(
  registry: PassRegistry,
  store: AnnotationStore,
  game: Game,
  plies: Ply[],
  services: PassServices,
  opts: RunOptions = {},
): Promise<RunResult> {
  const signal = opts.signal ?? new AbortController().signal;
  const order = registry.order(opts.targets);
  const outputs: Record<string, unknown> = {};
  const stamps: Record<string, string> = {};
  const ran: string[] = [];
  const cached: string[] = [];
  const forced = new Set(opts.force ?? []);

  for (let k = 0; k < order.length; k++) {
    if (signal.aborted) throw new AbortError();
    const pass = order[k]!;
    const upstream = pass.requires.map((r) => `${r}@${stamps[r]}`).join(',');
    const stamp = `v${pass.version}|${pass.cacheKey?.({ services, game }) ?? ''}|${upstream}`;
    stamps[pass.id] = stamp;
    const report = (fraction: number, detail?: string) =>
      opts.onProgress?.({ passId: pass.id, label: pass.label, fraction, overall: (k + fraction) / order.length, detail });

    const upstreamRan = pass.requires.some((r) => ran.includes(r));
    if (!forced.has(pass.id) && !upstreamRan) {
      const stored = await store.load(game.id, pass.id);
      if (stored && stored.stamp === stamp) {
        outputs[pass.id] = stored.data;
        cached.push(pass.id);
        report(1);
        opts.onPassDone?.(pass.id, stored.data, true);
        continue;
      }
    }

    report(0);
    const data = await pass.run({
      game,
      plies,
      services,
      signal,
      progress: report,
      get: <T>(id: string): T => {
        if (!pass.requires.includes(id)) throw new Error(`Pass ${pass.id} read ${id} without requiring it`);
        return outputs[id] as T;
      },
    });
    if (signal.aborted) throw new AbortError();
    await store.save(game.id, pass.id, pass.version, stamp, data);
    outputs[pass.id] = data;
    ran.push(pass.id);
    report(1);
    opts.onPassDone?.(pass.id, data, false);
  }
  return { outputs, ran, cached };
}
