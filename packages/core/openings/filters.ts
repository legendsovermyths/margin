import type { ExplorerRequest } from '../net/types';
import type { TimeClass } from '../types';

/** Choices for the opening explorer. They sync with the board's view, so every value must survive JSON. */
export interface ExplorerFilters {
  /** Show your own games instead of `explorerDb`. Apart from it, so versions without "My games" still read the record. */
  myGames: boolean;
  myTime: TimeClass | 'all';
  lichessSpeeds: Speed[];
  lichessRatings: RatingBand[];
}

export const SPEEDS = ['bullet', 'blitz', 'rapid', 'classical'] as const;
export type Speed = (typeof SPEEDS)[number];

/** Rating bands, each made of the explorer API's rating groups. */
export const RATING_BANDS = [
  { id: 'to1200', label: 'Under 1200', groups: [0, 1000] },
  { id: 'to1600', label: '1200–1600', groups: [1200, 1400] },
  { id: 'to2000', label: '1600–2000', groups: [1600, 1800] },
  { id: 'over2000', label: '2000+', groups: [2000, 2200, 2500] },
] as const;
export type RatingBand = (typeof RATING_BANDS)[number]['id'];

export const MY_TIMES: { id: TimeClass | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'bullet', label: 'Bullet' },
  { id: 'blitz', label: 'Blitz' },
  { id: 'rapid', label: 'Rapid' },
  { id: 'classical', label: 'Classical' },
  { id: 'daily', label: 'Daily' },
];

export const DEFAULT_FILTERS: ExplorerFilters = {
  myGames: false,
  myTime: 'all',
  lichessSpeeds: ['blitz', 'rapid', 'classical'],
  lichessRatings: ['to2000', 'over2000'],
};

export function lichessQuery(f: ExplorerFilters): Pick<ExplorerRequest, 'speeds' | 'ratings'> {
  return {
    speeds: SPEEDS.filter((s) => f.lichessSpeeds.includes(s)),
    ratings: RATING_BANDS.filter((b) => f.lichessRatings.includes(b.id)).flatMap((b) => [...b.groups]),
  };
}

/** Turn one choice on or off, keeping at least one on. */
export function toggled<T>(on: readonly T[], x: T): T[] {
  if (!on.includes(x)) return [...on, x];
  return on.length > 1 ? on.filter((y) => y !== x) : [...on];
}
