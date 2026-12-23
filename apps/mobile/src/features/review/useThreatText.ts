import { useEffect, useState } from 'react';
import { findThreat, type Threat } from '@margin/core/explain/threat';
import { checkPosition } from '../../analysis/engines';

/** What the other side can do to you here, once asked (as on the desktop). */
export function useThreatText(fen: string, on: boolean, me?: 'white' | 'black'): Threat | 'checking' | undefined {
  const [state, setState] = useState<{ fen: string; value: Threat | 'checking' | undefined }>();
  useEffect(() => {
    if (!on) return setState(undefined);
    let alive = true;
    setState({ fen, value: 'checking' });
    void findThreat(fen, (p, nodes) => checkPosition(p, { limits: { nodes }, multipv: 1 }), me)
      .then((value) => alive && setState({ fen, value }))
      .catch(() => alive && setState(undefined));
    return () => {
      alive = false;
    };
  }, [fen, on, me]);
  return state?.fen === fen ? state.value : undefined;
}
