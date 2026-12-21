import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import type { PuzzleBankInfo } from '@margin/app/puzzles/types';
import { LEVELS, type Puzzle } from '@margin/core/trainer/puzzles';
import { getPuzzleBank } from '../../data/puzzles';
import { buildOwnPuzzles } from './ownPuzzles';
import { useTrainerConfig } from './useTrainerConfig';

/**
 * What the trainer and the setup screen both need: the config, the puzzle
 * bank's themes, the puzzles from your games, the rating window and how many
 * puzzles match it.
 */
export function useTrainingSetup(rating: number | undefined, opts: { ownAlways?: boolean } = {}) {
  const cfg = useTrainerConfig();
  const [info, setInfo] = useState<PuzzleBankInfo>();
  const [own, setOwn] = useState<Puzzle[]>();
  const [matchCount, setMatchCount] = useState<number>();
  const loadOwn = opts.ownAlways || cfg.source === 'games';

  useEffect(() => {
    void getPuzzleBank()
      .then((b) => b.info())
      .then(setInfo)
      .catch((e: Error) => console.warn('[tactics] puzzle bank', e.message));
  }, []);
  // Puzzles from your games, again each time the screen is shown (games may have been reviewed since).
  useFocusEffect(
    useCallback(() => {
      if (loadOwn) void buildOwnPuzzles().then(setOwn);
    }, [loadOwn]),
  );

  const range = useMemo<[number, number]>(() => {
    if (cfg.level === 'custom') return cfg.custom;
    const lvl = LEVELS.find((l) => l.id === cfg.level);
    if (lvl) return lvl.range;
    const r = Math.round(rating ?? 1500);
    return [r - 150, r + 150];
  }, [cfg.level, cfg.custom, rating]);

  useEffect(() => {
    if (cfg.source !== 'bank') return;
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
  }, [cfg.themes, range, cfg.source]);

  return { cfg, info, own, setOwn, range, matchCount };
}
