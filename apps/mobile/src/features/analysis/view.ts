import { useMemo } from 'react';
import { DEFAULT_FILTERS, type ExplorerFilters } from '@margin/core/openings/filters';
import { DEFAULT_TOOLS, type BoardTools } from '@margin/app/analysis/viewOptions';
import { updateSettings, useSettings } from '../../data/settings';

/**
 * Which parts of the board are shown. The desktop keeps this in its `useView`
 * store and syncs it as the 'analysis.view' setting; the phone reads and
 * writes the same record, so the shape must stay exactly the desktop's.
 */
export interface ViewToggles extends ExplorerFilters, BoardTools {
  engine: boolean;
  lines: number;
  /** Stop searching at this depth (0 = never). */
  depthCap: number;
  arrows: boolean;
  evalBar: boolean;
  threat: boolean;
  explorer: boolean;
  explorerDb: 'masters' | 'lichess';
  tablebase: boolean;
  comments: boolean;
  coordinates: boolean;
}

export const DEFAULT_VIEW: ViewToggles = {
  engine: true,
  lines: 3,
  depthCap: 0,
  arrows: true,
  evalBar: true,
  threat: false,
  explorer: true,
  explorerDb: 'masters',
  tablebase: true,
  comments: true,
  coordinates: true,
  ...DEFAULT_FILTERS,
  ...DEFAULT_TOOLS,
};

/** The synced record over the defaults; keys a newer desktop adds are kept. */
export function readView(raw: unknown): ViewToggles {
  return raw && typeof raw === 'object' ? { ...DEFAULT_VIEW, ...(raw as Partial<ViewToggles>) } : { ...DEFAULT_VIEW };
}

export function useView(): ViewToggles {
  const raw = useSettings((s) => s.values['analysis.view']);
  return useMemo(() => readView(raw), [raw]);
}

export function setView(patch: Partial<ViewToggles>): void {
  void updateSettings({ 'analysis.view': { ...readView(useSettings.getState().values['analysis.view']), ...patch } });
}
