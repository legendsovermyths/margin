import { useCallback, useLayoutEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Empty, Rule } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import type { ReportProps } from '../../navigation/types';
import { EvalGraph } from './EvalGraph';
import { ReviewTab, TABS, type TabId } from './tabs';
import { useReviewData } from './useReviewData';

const HEADING: Partial<Record<TabId, string>> = { report: 'Summary' };
/** Longer titles than this don't fit the header beside the back button. */
const TITLE_MAX = 30;

/**
 * Everything the review found, on one page: the graph, then each section in
 * turn. Tapping a move, a moment or a point on the graph goes back to the
 * review at that move.
 */
export function ReportScreen({ route, navigation }: ReportProps) {
  const { gameId, ply } = route.params;
  const data = useReviewData(gameId);
  const insets = useSafeAreaInsets();
  const [cursor, setCursor] = useState(ply ?? 0);
  const white = data?.game.white.name;
  const black = data?.game.black.name;
  useLayoutEffect(() => {
    if (!white || !black) return;
    const players = `${white} – ${black}`;
    navigation.setOptions({ title: players.length <= TITLE_MAX ? players : 'Report' });
  }, [navigation, white, black]);
  const back = useCallback((i: number) => navigation.popTo('Review', { gameId, ply: i }, { merge: true }), [navigation, gameId]);

  if (data === undefined) return <View style={s.root} />;
  if (data === null) return <View style={s.root}><Empty title="This game is no longer in your library" /></View>;
  return (
    <ScrollView
      style={s.root}
      contentContainerStyle={[s.content, { paddingLeft: insets.left + space(4), paddingRight: insets.right + space(4), paddingBottom: insets.bottom + space(8) }]}
      testID="report"
    >
      <View style={s.page}>
        <EvalGraph data={data} cursor={cursor} onJump={setCursor} onPick={back} />
        {TABS.map((t) => (
          <View key={t.id} style={s.section}>
            <Rule />
            <Text style={s.heading} accessibilityRole="header">
              {HEADING[t.id] ?? t.label}
            </Text>
            <ReviewTab id={t.id} data={data} ply={ply ?? 0} onJump={back} />
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  content: { paddingTop: space(4) },
  page: { width: '100%', maxWidth: 720, alignSelf: 'center', gap: space(6) },
  section: { gap: space(4) },
  heading: { marginTop: space(2), fontFamily: font.serifMedium, fontSize: 26, lineHeight: 32, color: color.text },
});
