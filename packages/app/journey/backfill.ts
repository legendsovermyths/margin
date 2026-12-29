import type { GameSummary, TacticsOutput, WinprobOutput } from '@margin/core/pipeline/passes';
import { foundMotifs } from '@margin/core/pipeline/passes/summary';
import { playFacts } from '@margin/core/play/play';
import type { Ply } from '@margin/core/types';

export interface BackfillDeps {
  summaries(): Promise<GameSummary[]>;
  plies(gameId: string): Promise<Ply[]>;
  /** One pass's stored output for a game. */
  pass(gameId: string, passId: string): Promise<unknown>;
  /** Store a summary without counting it as a change to sync: every device can work it out. */
  save(s: GameSummary): Promise<void>;
}

/** Summaries that can't be completed from what is stored; not tried again while the app runs. */
const hopeless = new Set<string>();
let running: Promise<number> | undefined;

/**
 * Reviews from before summaries said how a game was played get it from what
 * they stored, without being searched again. A few milliseconds a game, a few
 * games at a time, so the app stays quick. Returns how many were completed.
 */
export function backfillPlay(d: BackfillDeps): Promise<number> {
  return (running ??= run(d).finally(() => (running = undefined)));
}

async function run(d: BackfillDeps): Promise<number> {
  let done = 0;
  for (const s of await d.summaries()) {
    if (s.play || hopeless.has(s.gameId)) continue;
    const [plies, win, tactics] = await Promise.all([d.plies(s.gameId), d.pass(s.gameId, 'winprob') as Promise<WinprobOutput | undefined>, d.pass(s.gameId, 'tactics') as Promise<TacticsOutput | undefined>]);
    const play = win && playFacts(plies, win.winsWhite);
    if (!play) {
      hopeless.add(s.gameId);
      continue;
    }
    await d.save({ ...s, play, ...(tactics ? { foundMotifs: foundMotifs(tactics.played, plies) } : {}) });
    if (++done % 5 === 0) await new Promise((r) => setTimeout(r));
  }
  return done;
}

