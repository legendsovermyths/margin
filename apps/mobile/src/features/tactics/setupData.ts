import { useEffect, useMemo, useState } from 'react';
import type { PuzzleBankInfo } from '@margin/app/puzzles/types';
import { rangeOf } from '@margin/app/trainer/practice';
import { getPuzzleBank } from '../../data/puzzles';
import { useTrainerConfig } from './useTrainerConfig';

/** What the setup screen shows: the config, the puzzle set's themes, and how many puzzles match. */
export function useTrainingSetup(rating: number | undefined) {
  const cfg = useTrainerConfig();
  const [info, setInfo] = useState<PuzzleBankInfo>();
  const [matchCount, setMatchCount] = useState<number>();
  useEffect(() => {
    void getPuzzleBank()
      .then((b) => b.info())
      .then(setInfo)
      .catch((e: Error) => console.warn('[tactics] puzzle bank', e.message));
  }, []);
  const range = useMemo(() => rangeOf(cfg, rating), [cfg, rating]);
  useEffect(() => {
    if (cfg.mode !== 'bank' && cfg.mode !== 'set') return;
    let alive = true;
    const t = setTimeout(
      () =>
        void getPuzzleBank()
          .then((b) => b.count({ themes: cfg.themes, minRating: range[0], maxRating: range[1] }))
          .then((n) => alive && setMatchCount(n)),
      150,
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [cfg.themes, range, cfg.mode]);

  return { cfg, info, matchCount };
}
