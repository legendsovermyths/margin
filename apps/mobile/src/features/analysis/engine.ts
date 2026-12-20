import { useEffect, useRef, useState } from 'react';
import { LiveEngines } from '@margin/core/engine/live';
import type { LiveEvent, PlayRequest } from '@margin/core/engine/types';
import { ENGINE_PRESETS, type EngineLine } from '@margin/core/types';
import { UciSession } from '@margin/core/uci/session';
import { NativeTransport, deviceInfo, engineSlot } from '../../engine/native';

// The analysis board's engines, each on its own fixed slot: infinite analysis,
// and the practice opponent. The opponent's slot also answers threat queries
// while no practice game is on. They run only while the board is on screen and
// the app is in front.

/** Per slot, when its latest engine has quit. A new engine on the slot waits for the one before. */
const free = new Map<number, Promise<void>>();

async function startOn(slot: number, options: Record<string, string | number | boolean>): Promise<UciSession> {
  const before = free.get(slot);
  let release!: () => void;
  free.set(slot, new Promise<void>((r) => (release = r)));
  await before;
  const transport = new NativeTransport(slot);
  const off = transport.onExit(() => {
    off();
    release();
  });
  const session = new UciSession(transport);
  try {
    await session.start(20_000);
    await session.setOptions(options);
  } catch (e) {
    if (transport.alive) transport.close();
    else release();
    throw e;
  }
  return session;
}

const PLAYER_OPTIONS = { Threads: 1, Hash: 16 };

let engines: LiveEngines | null = null;

function live(): LiveEngines {
  engines ??= new LiveEngines({
    analyser: () => startOn(engineSlot.analysis(), { Threads: Math.max(1, deviceInfo().performanceCores), Hash: 128, UCI_ShowWDL: 'true' }),
    player: () => {
      closeThreat();
      return startOn(engineSlot.player(), PLAYER_OPTIONS);
    },
  });
  return engines;
}

/**
 * Quit every engine of the board. The next request starts fresh ones; a search
 * cut off by quitting never settles, so the old queues are dropped with them.
 */
export function shutdownEngines(): void {
  closeThreat();
  const e = engines;
  engines = null;
  if (!e) return;
  // Give a running search a moment to stop cleanly before quitting.
  void Promise.race([e.stopLive(), new Promise((r) => setTimeout(r, 800))]).finally(() => e.shutdown());
}

let liveSeq = 0;

/** Infinite analysis of `fen` while enabled; restarts (debounced) when the position changes. */
/**
 * The desktop's "no limit" (depthCap 0, synced) stops here on a phone: the best
 * move almost never changes later, and the cores and battery go idle.
 */
export const PHONE_MAX_DEPTH = 40;

export function useLiveEngine(fen: string, enabled: boolean, lines: number, depthCap: number): LiveEvent | undefined {
  const [ev, setEv] = useState<LiveEvent>();
  const id = useRef('');
  useEffect(() => {
    setEv(undefined);
    if (!enabled) {
      id.current = '';
      void engines?.stopLive();
      return;
    }
    const t = setTimeout(() => {
      const mine = `live-${++liveSeq}`;
      id.current = mine;
      live()
        .start({ id: mine, fen, multipv: lines, maxDepth: depthCap || PHONE_MAX_DEPTH }, (e) => {
          if (e.id === id.current) setEv(e);
        })
        .catch((err: Error) => console.warn('[analysis] engine:', err.message));
    }, 60);
    return () => clearTimeout(t);
  }, [fen, enabled, lines, depthCap]);
  return ev;
}

/** The practice opponent's move at the requested strength. */
export function playMove(req: PlayRequest): Promise<string | null> {
  return live().play(req);
}

// ---------- Threat ----------

interface Threat {
  session: Promise<UciSession>;
  /** Searches run one at a time. */
  chain: Promise<unknown>;
}
let threat: Threat | null = null;

function closeThreat(): void {
  const t = threat;
  threat = null;
  void t?.session.then((s) => s.quit()).catch(() => undefined);
}

/**
 * The best move in `fen` at the review engines' Fast depth (300,000 nodes),
 * searched on the practice opponent's engine. Undefined when cancelled.
 */
export function searchThreat(fen: string, signal: AbortSignal): Promise<EngineLine | undefined> {
  if (!threat) {
    const session = startOn(engineSlot.player(), PLAYER_OPTIONS);
    threat = { session, chain: session.catch(() => undefined) };
  }
  const t = threat;
  const run = async (): Promise<EngineLine | undefined> => {
    if (signal.aborted || threat !== t) return undefined;
    const s = await t.session;
    const onAbort = () => s.stopSearch();
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      const ev = await s.search(fen, { nodes: ENGINE_PRESETS.fast.nodes }, 1, { engine: 'stockfish', version: s.id.version });
      return signal.aborted ? undefined : ev.lines[0];
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  };
  const next = t.chain.then(run);
  t.chain = next.catch(() => undefined);
  return next;
}
