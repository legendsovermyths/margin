import { useEffect, useState } from 'react';
import type { EngineLine, TablebaseResult } from '@margin/core/types';
import type { ExplorerResponse } from '@margin/core/net/types';
import { nullMoveFen } from '@margin/core/analysis/tree';
import { queryExplorer } from '@margin/core/net/explorer';
import { pieceCount, probeTablebase } from '@margin/core/net/tablebase';
import type { ExplorerFilters } from '@margin/core/openings/filters';
import { myGamesAt, type MyGames } from '@margin/core/openings/myGames';
import { useStoreQuery } from '../../data/hooks';
import { searchThreat } from './engine';

export { pieceCount };

/** The opponent's best move if it were their turn (null-move search). */
export function useThreat(fen: string, enabled: boolean): { line?: EngineLine; fen?: string; unavailable?: boolean } {
  const [state, setState] = useState<{ line?: EngineLine; fen?: string; unavailable?: boolean }>({});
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
      searchThreat(nf, ctrl.signal)
        .then((line) => !ctrl.signal.aborted && setState({ line, fen: nf }))
        .catch((e: Error) => console.warn('[analysis] threat:', e.message));
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [fen, enabled]);
  return state;
}

/** The Lichess opening explorer. The phone has no Lichess token yet, so the players database asks for one. */
export function useExplorer(fen: string, db: 'masters' | 'lichess', enabled: boolean): ExplorerResponse | 'loading' | undefined {
  const [state, setState] = useState<ExplorerResponse | 'loading'>();
  useEffect(() => {
    if (!enabled) {
      setState(undefined);
      return;
    }
    let alive = true;
    setState('loading');
    const t = setTimeout(() => {
      void queryExplorer({ db, fen }, null).then((r) => alive && setState(r));
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [fen, db, enabled]);
  return state;
}

/** Your own games from the position; undefined while it looks them up for the first time. */
export function useMyGames(fen: string, time: ExplorerFilters['myTime'], enabled: boolean): MyGames | 'failed' | undefined {
  const r = useStoreQuery(
    async (store) => ({ fen, time, value: enabled ? await myGamesAt(fen, store.myGames, time).catch((e: Error) => (console.warn('[analysis] my games:', e.message), 'failed' as const)) : undefined }),
    [fen, time, enabled],
    ['games', 'annotations'],
  );
  return r?.fen === fen && r.time === time ? r.value : undefined;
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
    void probeTablebase(fen).then((r) => alive && setState(r));
    return () => {
      alive = false;
    };
  }, [fen, enabled]);
  return state;
}
