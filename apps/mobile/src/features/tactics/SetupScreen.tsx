import { ScrollView, StyleSheet } from 'react-native';
import { color, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import { loadRating } from './data';
import { Setup } from './Setup';
import { useTrainingSetup } from './setupData';

/** What to train: its own screen, so the trainer itself never scrolls. */
export function TrainingSetupScreen() {
  const rating = useStoreQuery((s) => loadRating(s), [], ['meta']);
  const { cfg, info, own, range, matchCount } = useTrainingSetup(rating?.rating, { ownAlways: true });
  return (
    <ScrollView style={s.root} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" testID="training-setup">
      <Setup cfg={cfg} info={info} ownCount={own?.length} range={range} matchCount={matchCount} rating={rating?.rating} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space(4), paddingTop: space(4), paddingBottom: space(16) },
});
