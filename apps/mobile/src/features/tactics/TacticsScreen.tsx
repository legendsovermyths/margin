import { useCallback, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { color } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import { dueReviews } from './data';
import { quitTacticsEngine } from './engine';
import { ProgressView } from './ProgressView';
import { Trainer, type TrainerMode } from './Trainer';

/** The Puzzles tab: one puzzle at a time on the shared board frame. Missed puzzles that are due are offered from the dock. */
export function TacticsScreen() {
  const [mode, setMode] = useState<TrainerMode>('train');
  const due = useStoreQuery((s) => dueReviews(s), [], ['puzzle_review']) ?? 0;

  // The tactics engine only runs while the screen is shown.
  useFocusEffect(useCallback(() => () => quitTacticsEngine(), []));

  return <Trainer key={mode} mode={mode} due={due} onMode={setMode} />;
}

/** Rating, strengths and weak spots, pushed from the Puzzles header. */
export function PuzzleProgressScreen() {
  const { width, height } = useWindowDimensions();
  return (
    <View style={s.root}>
      <ProgressView wide={width >= 900 || width > height * 1.2} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
});
