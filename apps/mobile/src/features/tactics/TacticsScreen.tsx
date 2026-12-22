import { useCallback, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { color } from '../../design/tokens';
import { checkNewGames } from './data';
import { quitTacticsEngine } from './engine';
import { Practice } from './Practice';
import { ProgressView } from './ProgressView';
import { Today } from './Today';

/** The Puzzles tab: today's training, with practice of your own choosing one step in. */
export function TacticsScreen() {
  const [screen, setScreen] = useState<'today' | 'practice' | 'missed'>('today');

  // The tactics engine only runs while the screen is shown.
  useFocusEffect(
    useCallback(() => {
      checkNewGames();
      return () => quitTacticsEngine();
    }, []),
  );

  if (screen === 'today') return <Today onPractice={() => setScreen('practice')} />;
  return <Practice key={screen} missed={screen === 'missed'} onBack={() => setScreen(screen === 'missed' ? 'practice' : 'today')} onMissed={() => setScreen('missed')} />;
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
