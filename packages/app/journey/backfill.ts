import type { GameSummary, TacticsOutput, WinprobOutput } from '@margin/core/pipeline/passes';
import { foundMotifs } from '@margin/core/pipeline/passes/summary';
import { playFacts } from '@margin/core/play/play';
import type { Ply } from '@margin/core/types';

export type PlayedHow = Pick<GameSummary, 'gameId' | 'play' | 'foundMotifs'>;

export interface BackfillDeps {
  summaries(): Promise<GameSummary[]>;
  plies(gameId: string): Promise<Ply[]>;
  /** One pass's stored output for a game. */
  pass(gameId: string, passId: string): Promise<unknown>;
  /**
   * Add this to the summaries as they are now, where it is still missing: a game can have been reviewed
   * again or deleted since. Not counted as a change to sync, because every device can work it out.
   */
  save(batch: PlayedHow[]): Promise<void>;
}

/** Summaries that can't be completed from what is stored; not tried again while the app runs. */
const hopeless = new Set<string>();
const BATCH = 50;
let running: Promise<number> | undefined;
/** Reviews arrived while it ran, from another device perhaps. */
let again = false;

/**
 * Reviews from before summaries said how a game was played get it from what
 * they stored, without being searched again: a few milliseconds a game, saved a
 * batch at a time, so what is on screen isn't redrawn for each. Returns how many were completed.
 */
export function backfillPlay(d: BackfillDeps): Promise<number> {
  if (running) {
    again = true;
    return running;
  }
  const all = async () => {
    let n = 0;
    do {
      again = false;
      n += await run(d);
    } while (again);
    return n;
  };
  return (running = all().finally(() => (running = undefined)));
}

async function run(d: BackfillDeps): Promise<number> {
  let done = 0;
  let batch: PlayedHow[] = [];
  const flush = async () => {
    if (batch.length) await d.save(batch);
    batch = [];
  };
  for (const s of await d.summaries()) {
    if (s.play || hopeless.has(s.gameId)) continue;
    const [plies, win, tactics] = await Promise.all([d.plies(s.gameId), d.pass(s.gameId, 'winprob') as Promise<WinprobOutput | undefined>, d.pass(s.gameId, 'tactics') as Promise<TacticsOutput | undefined>]);
    const play = win && playFacts(plies, win.winsWhite);
    if (!play) {
      hopeless.add(s.gameId);
      continue;
    }
    batch.push({ gameId: s.gameId, play, ...(tactics ? { foundMotifs: foundMotifs(tactics.played, plies) } : {}) });
    done++;
    if (batch.length >= BATCH) await flush();
  }
  await flush();
  return done;
}

