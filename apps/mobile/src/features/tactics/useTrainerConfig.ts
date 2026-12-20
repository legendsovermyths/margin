import { useCallback, useMemo } from 'react';
import { updateSettings, useSettings } from '../../data/settings';
import { patchConfig, readConfig, type TrainerConfig } from './config';

/** The trainer config from the synced settings; `set` writes it back (and syncs it). */
export function useTrainerConfig(): TrainerConfig & { set(patch: Partial<TrainerConfig>): void } {
  const raw = useSettings((s) => s.values['tactics.config']);
  const cfg = useMemo(() => readConfig(raw), [raw]);
  const set = useCallback((patch: Partial<TrainerConfig>) => {
    void updateSettings({ 'tactics.config': patchConfig(useSettings.getState().values['tactics.config'], patch) });
  }, []);
  return useMemo(() => ({ ...cfg, set }), [cfg, set]);
}
