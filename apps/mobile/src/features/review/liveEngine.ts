import { useEffect, useRef, useState } from 'react';
import type { LiveEvent } from '@margin/core/engine/types';
import { LiveEngines } from '@margin/core/engine/live';
import { UciSession } from '@margin/core/uci/session';
import { NativeTransport, deviceInfo, engineSlot } from '../../engine/native';

/**
 * The Review screen's interactive engine (engineSlot.explore),
 * with all performance cores, for explored lines and retry attempts. It quits
 * when the last screen using it goes away.
 */
let engines: LiveEngines | null = null;
let users = 0;
let seq = 0;

async function openAnalyser(): Promise<UciSession> {
  for (let attempt = 0; ; attempt++) {
    try {
      const s = new UciSession(new NativeTransport(engineSlot.explore()));
      await s.start(20_000);
      await s.setOptions({ Threads: deviceInfo().performanceCores, Hash: 64, UCI_ShowWDL: 'true' });
      return s;
    } catch (e) {
      // The engine of a screen that just closed may still be quitting.
      if (attempt >= 12 || !/already in use/.test((e as Error).message)) throw e;
      await new Promise((r) => setTimeout(r, 150));
    }
  }
}

function live(): LiveEngines {
  engines ??= new LiveEngines({
    analyser: openAnalyser,
    player: () => Promise.reject(new Error('No practice engine on the Review screen')),
  });
  return engines;
}

/** Keep the engine while the calling screen is mounted. */
export function useLiveEngineOwner(): void {
  useEffect(() => {
    users++;
    return () => {
      users--;
      const e = engines;
      if (!e) return;
      void e.stopLive().finally(() => {
        if (users === 0 && engines === e) {
          e.shutdown();
          engines = null;
        }
      });
    };
  }, []);
}

/** Streamed analysis of `fen` while `enabled`, stopping at `maxDepth`. */
export function useLiveEngine(fen: string, enabled: boolean, multipv: number, maxDepth: number): { event?: LiveEvent; error?: string } {
  const [state, setState] = useState<{ event?: LiveEvent; error?: string }>({});
  const id = useRef('');
  useEffect(() => {
    setState({});
    if (!enabled) {
      id.current = '';
      if (engines) void engines.stopLive();
      return;
    }
    const t = setTimeout(() => {
      const mine = `review-${++seq}`;
      id.current = mine;
      live()
        .start({ id: mine, fen, multipv, maxDepth }, (e) => {
          if (e.id === id.current) setState({ event: e });
        })
        .catch((e: Error) => {
          if (id.current === mine) setState({ error: e.message });
        });
    }, 60);
    return () => clearTimeout(t);
  }, [fen, enabled, multipv, maxDepth]);
  useEffect(
    () => () => {
      id.current = '';
    },
    [],
  );
  return state;
}

/** Stop whatever the live engine is searching. */
export function stopLive(): void {
  if (engines) void engines.stopLive();
}
