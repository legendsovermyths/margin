import { useEffect, useState } from 'react';
import { findThreat, type Threat } from '@margin/core/explain/threat';
import { evaluatePositions } from '../../engine/nativeProvider';
import { useApp } from '../../lib/appState';

/** What the other side can do to you here, once asked. */
export function useThreatText(fen: string, on: boolean, me?: 'white' | 'black'): Threat | 'checking' | 'failed' | undefined {
  const version = useApp((s) => s.engine?.version);
  const [state, setState] = useState<{ fen: string; value: Threat | 'checking' | 'failed' | undefined }>();
  useEffect(() => {
    if (!on) return setState(undefined);
    setState({ fen, value: 'checking' });
    const ctrl = new AbortController();
    // Stepping through moves quickly shouldn't start a search for each.
    const t = setTimeout(() => {
      void findThreat(
        fen,
        async (p, nodes) => (await evaluatePositions([p], { limits: { nodes }, multipv: 1, version: version ?? 'unknown', exact: true }, undefined, ctrl.signal))[0]!,
        me,
      )
        .then((value) => !ctrl.signal.aborted && setState({ fen, value: value ?? 'failed' }))
        .catch(() => !ctrl.signal.aborted && setState({ fen, value: 'failed' }));
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [fen, on, me, version]);
  return state?.fen === fen ? state.value : undefined;
}
