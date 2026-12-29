import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Empty } from '../../design/components';
import { Columns, usePage } from '../../design/Page';
import { color, space } from '../../design/tokens';
import type { RootStackParams } from '../../navigation/types';
import { MilestoneRow } from './parts';
import { useJourney } from './useJourney';

/** Everything you've reached, newest first. */
export function MilestonesScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const list = useJourney()?.journey.milestones;
  const { two, page } = usePage();
  const half = two && list ? Math.ceil(list.length / 2) : (list?.length ?? 0);
  const rows = (xs: NonNullable<typeof list>) => xs.map((m) => <MilestoneRow key={m.id} m={m} onPress={() => nav.navigate('Summary', { gameId: m.gameId })} />);
  return (
    <ScrollView style={s.root} contentContainerStyle={s.body}>
      <View style={page}>{list && (list.length ? <Columns left={rows(list.slice(0, half))} right={rows(list.slice(half))} /> : <Empty title="None yet">New highest ratings, long streaks and big comebacks are kept here.</Empty>)}</View>
    </ScrollView>
  );
}

const s = StyleSheet.create({ root: { flex: 1, backgroundColor: color.bg }, body: { paddingHorizontal: space(5), paddingBottom: space(16) } });
