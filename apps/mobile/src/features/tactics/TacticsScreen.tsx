import { useCallback, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Choice } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import { dueReviews } from './data';
import { quitTacticsEngine } from './engine';
import { ProgressView } from './ProgressView';
import { Trainer, WIDE } from './Trainer';

type Tab = 'train' | 'progress' | 'review';

export function TacticsScreen() {
  const [tab, setTab] = useState<Tab>('train');
  const due = useStoreQuery((s) => dueReviews(s), [], ['puzzle_review']);
  const { width, height } = useWindowDimensions();
  const wide = width >= WIDE || width > height * 1.2;

  // The tactics engine only runs while the screen is shown.
  useFocusEffect(useCallback(() => () => quitTacticsEngine(), []));

  return (
    <SafeAreaView style={s.root} edges={['top', 'left', 'right']}>
      <View style={[s.head, wide && s.headWide]}>
        <Text style={s.title}>Tactics</Text>
        <Choice
          label="Tactics"
          value={tab}
          onChange={setTab}
          items={[
            { id: 'train', label: 'Train' },
            { id: 'progress', label: 'Progress' },
            { id: 'review', label: due ? `Review misses (${due})` : 'Review misses' },
          ]}
        />
      </View>
      <View style={s.body}>
        {/* Train stays mounted (and drawn, which the board's canvas needs) so a puzzle in progress survives a look at Progress. */}
        <View style={[StyleSheet.absoluteFill, tab !== 'train' && s.hidden]} accessibilityElementsHidden={tab !== 'train'}>
          <Trainer mode="train" />
        </View>
        {tab !== 'train' && <View style={[StyleSheet.absoluteFill, s.over]}>{tab === 'progress' ? <ProgressView wide={wide} /> : <Trainer mode="review" />}</View>}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  head: { paddingHorizontal: space(4), paddingTop: space(2), paddingBottom: space(2), gap: space(2) },
  headWide: { flexDirection: 'row', alignItems: 'flex-end', gap: space(8), paddingHorizontal: space(6), paddingBottom: space(3) },
  title: { fontFamily: font.serifMedium, fontSize: 30, color: color.text },
  body: { flex: 1 },
  hidden: { opacity: 0, pointerEvents: 'none' },
  over: { backgroundColor: color.bg },
});
