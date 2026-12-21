import { useCallback, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Choice } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import type { RootStackParams } from '../../navigation/types';
import { dueReviews } from './data';
import { quitTacticsEngine } from './engine';
import { ProgressView } from './ProgressView';
import { Trainer, useShownRating, WIDE } from './Trainer';

type Tab = 'train' | 'progress' | 'review';

export function TacticsScreen() {
  const [tab, setTab] = useState<Tab>('train');
  const due = useStoreQuery((s) => dueReviews(s), [], ['puzzle_review']);
  const { width, height } = useWindowDimensions();
  const wide = width >= WIDE || width > height * 1.2;
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const { rating, delta } = useShownRating();
  const setup = tab === 'train' ? <Button label="Setup" variant="quiet" onPress={() => nav.navigate('TrainingSetup')} testID="open-setup" /> : null;

  // The tactics engine only runs while the screen is shown.
  useFocusEffect(useCallback(() => () => quitTacticsEngine(), []));

  return (
    <SafeAreaView style={s.root} edges={['top', 'left', 'right']}>
      <View style={[s.head, wide && s.headWide]}>
        <View style={s.titleRow}>
          <Text style={s.title}>Tactics</Text>
          {!wide && setup}
        </View>
        <View style={[s.tabRow, wide && s.flex]}>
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
          {wide && <View style={s.flex} />}
          {wide && setup}
          {/* Beside the board (iPad) the panel shows the rating; on a phone it sits here, out of the board's way. */}
          {!wide && tab !== 'progress' && rating !== undefined && (
            <Text style={s.rating} testID="rating" accessibilityLabel={`Puzzle rating ${Math.round(rating)}`}>
              {Math.round(rating)}
              {delta !== undefined && (
                <Text style={[s.delta, delta >= 0 ? s.up : s.down]} testID="rating-delta">
                  {'  '}
                  {delta >= 0 ? '+' : '−'}
                  {Math.abs(delta)}
                </Text>
              )}
            </Text>
          )}
        </View>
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
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space(4), marginRight: -space(2), minHeight: 44 },
  title: { fontFamily: font.serifMedium, fontSize: 30, color: color.text },
  tabRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space(3) },
  flex: { flex: 1 },
  rating: { fontFamily: font.monoMedium, fontSize: 15, color: color.text, fontVariant: ['tabular-nums'] },
  delta: { fontFamily: font.mono, fontSize: 14 },
  up: { color: color.positive },
  down: { color: color.accentInk },
  body: { flex: 1 },
  hidden: { opacity: 0, pointerEvents: 'none' },
  over: { backgroundColor: color.bg },
});
