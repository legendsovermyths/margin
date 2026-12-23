import { useEffect, useRef, useState } from 'react';
import type { ExplorerResponse, LiveEvent } from '@shared/ipc';
import type { EngineLine, TablebaseResult } from '@margin/core/types';
import { ENGINE_PRESETS } from '@margin/core/types';
import { nullMoveFen } from '@margin/core/analysis/tree';
import { fenKey } from '@margin/core/chess/position';
import { evaluatePositions } from '../../engine/nativeProvider';
import { lichessQuery, type ExplorerFilters } from '@margin/core/openings/filters';
import { myGamesAt, type MyGames } from '@margin/core/openings/myGames';
import { myGamesSource, onLibraryChange } from '../../db/myGames';
import { useApp } from '../../lib/appState';

let liveSeq = 0;

/** Infinite analysis of `fen` while enabled; restarts (debounced) when the position changes. */
export function useLiveEngine(fen: string, enabled: boolean, lines: number, depthCap: number): LiveEvent | undefined {
  const [ev, setEv] = useState<LiveEvent>();
  const id = useRef('');
  useEffect(() => {
    const off = window.margin.engine.onLive((e) => {
      if (e.id === id.current) setEv(e);
    });
    return off;
  }, []);
  useEffect(() => {
    setEv(undefined);
    if (!enabled) {
      id.current = '';
      void window.margin.engine.liveStop();
      return;
    }
    const t = setTimeout(() => {
      id.current = `live-${++liveSeq}`;
      void window.margin.engine.liveStart({ id: id.current, fen, multipv: lines, maxDepth: depthCap || undefined });
    }, 60);
    return () => clearTimeout(t);
  }, [fen, enabled, lines, depthCap]);
  useEffect(() => () => void window.margin.engine.liveStop(), []);
  return ev;
}

/** The opponent's best move if it were their turn (null-move search), from the cached review pool. */
export function useThreat(fen: string, enabled: boolean): { line?: EngineLine; fen?: string; unavailable?: boolean } {
  const [state, setState] = useState<{ line?: EngineLine; fen?: string; unavailable?: boolean }>({});
  const version = useApp((s) => s.engine?.version);
  useEffect(() => {
    setState({});
    if (!enabled) return;
    const nf = nullMoveFen(fen);
    if (!nf) {
      setState({ unavailable: true });
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      evaluatePositions([{ fen: nf, fenKey: fenKey(nf) }], { limits: { nodes: ENGINE_PRESETS.fast.nodes }, multipv: 1, version: version ?? 'unknown' }, undefined, ctrl.signal)
        .then(([ev]) => !ctrl.signal.aborted && setState({ line: ev?.lines[0], fen: nf }))
        .catch(() => undefined);
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [fen, enabled, version]);
  return state;
}

export function useExplorer(fen: string, db: 'masters' | 'lichess', filters: ExplorerFilters, enabled: boolean): ExplorerResponse | 'loading' | undefined {
  const [state, setState] = useState<ExplorerResponse | 'loading'>();
  const chosen = JSON.stringify(lichessQuery(filters));
  useEffect(() => {
    if (!enabled) {
      setState(undefined);
      return;
    }
    let alive = true;
    setState('loading');
    const t = setTimeout(() => {
      void window.margin.explorer.query({ db, fen, ...(db === 'lichess' ? (JSON.parse(chosen) as ReturnType<typeof lichessQuery>) : {}) }).then((r) => alive && setState(r));
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [fen, db, chosen, enabled]);
  return state;
}

/** Your own games from the position; undefined while it looks them up for the first time. */
export function useMyGames(fen: string, time: ExplorerFilters['myTime'], enabled: boolean): MyGames | 'failed' | undefined {
  const [state, setState] = useState<{ fen: string; value: MyGames | 'failed' }>();
  const [changes, setChanges] = useState(0);
  useEffect(() => (enabled ? onLibraryChange(() => setChanges((n) => n + 1)) : undefined), [enabled]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    myGamesAt(fen, myGamesSource, time).then(
      (value) => alive && setState({ fen, value }),
      (e: Error) => {
        console.error('[analysis] my games:', e);
        if (alive) setState({ fen, value: 'failed' });
      },
    );
    return () => {
      alive = false;
    };
  }, [fen, time, enabled, changes]);
  return enabled && state?.fen === fen ? state.value : undefined;
}

export function pieceCount(fen: string): number {
  return (fen.split(' ')[0] ?? '').replace(/[^a-zA-Z]/g, '').length;
}

export function useTablebase(fen: string, enabled: boolean): TablebaseResult | null | 'loading' | undefined {
  const [state, setState] = useState<TablebaseResult | null | 'loading'>();
  useEffect(() => {
    if (!enabled || pieceCount(fen) > 7 || fen.split(' ')[2] !== '-') {
      setState(undefined);
      return;
    }
    let alive = true;
    setState('loading');
    void window.margin.tablebase.probe(fen).then((r) => alive && setState(r));
    return () => {
      alive = false;
    };
  }, [fen, enabled]);
  return state;
}
