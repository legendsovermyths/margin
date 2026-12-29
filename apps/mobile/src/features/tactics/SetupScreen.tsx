import { ScrollView, StyleSheet } from 'react-native';
import { oneColumn } from '../../design/Page';
import { color, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import { dueReviews, loadRating } from './data';
import { Setup } from './Setup';
import { useTrainingSetup } from './setupData';

/** What to practise: its own screen, so the trainer itself never scrolls. */
export function TrainingSetupScreen() {
  const rating = useStoreQuery((s) => loadRating(s), [], ['meta']);
  const { cfg, info, matchCount } = useTrainingSetup(rating?.rating);
  const due = useStoreQuery((s) => dueReviews(s), [], ['puzzle_review']);
  return (
    <ScrollView style={s.root} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" testID="training-setup">
      <Setup cfg={cfg} info={info} due={due} matchCount={matchCount} rating={rating?.rating} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  body: { ...oneColumn, paddingHorizontal: space(4), paddingTop: space(4), paddingBottom: space(16) },
});
