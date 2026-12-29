import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { playOnPositions, sparringElo } from '@margin/app/journey/playOn';
import { focusTheme, puzzlesLine } from '@margin/app/journey/journey';
import { sparringText } from '@margin/app/journey/words';
import type { WinprobOutput } from '@margin/core/pipeline/passes';
import { formatDate } from '@margin/app/lib/format';
import { Button } from '../../design/components';
import { showMenu } from '../../design/sheet';
import { color, font, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import type { RootStackParams } from '../../navigation/types';
import { ELO_CHOICES } from '../analysis/store';
import { Block, p } from './parts';
import { workOn, type JourneyData } from './useJourney';

/** The one thing to work on: what it is, how it is going, and where to practise it. */
export function Focus({ data }: { data: JourneyData }) {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const { focus, choices } = data.journey;
  const [showing, setShowing] = useState(false);
  const top = choices[0];
  if (!focus && !top)
    return (
      <Block title="What to work on">
        <Text style={p.text}>{data.journey.reviewed < 8 ? 'Review a few more games, and Margin picks the one thing that would help you most.' : 'Nothing costs you enough to single out. Keep going.'}</Text>
      </Block>
    );

  const choose = () =>
    showMenu({
      title: 'What to work on',
      message: 'The costliest first, from your last 40 reviewed games.',
      items: [
        ...choices.filter((c) => c.id !== focus?.kept.id).slice(0, 5).map((c) => ({ label: c.title, onPress: () => void workOn(c) })),
        ...(focus ? [{ label: 'Nothing for now', onPress: () => void workOn(null) }] : []),
      ],
    });
  const id = focus?.kept.id ?? top!.id;
  const theme = focusTheme(id);
  return (
    <Block title={focus ? 'Working on' : 'What to work on'}>
      <Text style={s.focus} testID="focus">
        {focus?.title ?? top!.title}
      </Text>
      <Text style={p.text}>{focus?.progress.text ?? top!.why}</Text>
      {focus && theme && <Text style={p.quiet}>{puzzlesLine(id, data.today, data.now)}</Text>}
      {focus?.progress.done && <Text style={p.text}>You could move on to something new.</Text>}
      <View style={s.actions}>
        {!focus && <Button label="Work on this" variant="primary" onPress={() => void workOn(top!)} testID="work-on" />}
        {focus && id === 'finish' && <Button label={showing ? 'Hide positions' : 'Play won positions'} variant="primary" onPress={() => setShowing((v) => !v)} testID="play-on" />}
        {focus && id !== 'finish' && theme && <Button label="Today’s puzzles" variant="primary" onPress={() => nav.navigate('Tabs', { screen: 'Tactics', params: undefined })} />}
        {(focus || choices.length > 1) && <Button label={focus ? 'Change' : 'Something else'} variant="quiet" onPress={choose} testID="change-focus" />}
      </View>
      {focus && id === 'finish' && showing && <PlayOn data={data} />}
    </Block>
  );
}

/** Positions you were winning in games you didn't win, to finish against Stockfish. */
function PlayOn({ data }: { data: JourneyData }) {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const list = useStoreQuery(
    (store) => playOnPositions({ games: data.games, summaries: data.summaries, plies: (id) => store.plies(id), winprob: async (id) => (await store.annotationStore.load(id, 'winprob'))?.data as WinprobOutput | undefined }),
    [data.games, data.summaries],
    [],
  );
  if (!list) return null;
  if (!list.length) return <Text style={p.text}>No won position got away lately.</Text>;
  const elo = sparringElo(data.journey.rated.at(-1)?.rating, ELO_CHOICES);
  return (
    <View>
      <Text style={p.quiet}>You were winning here. Win it this time, against {sparringText(elo)}.</Text>
      {list.map((x) => (
        <Pressable key={x.gameId} accessibilityRole="button" testID="play-on-position" onPress={() => nav.navigate('Tabs', { screen: 'Analysis', params: { gameId: x.gameId, ply: x.ply, playOn: { elo } } })} style={({ pressed }) => [s.position, pressed && p.pressed]}>
          <Text style={s.opponent} numberOfLines={1}>
            Against {x.opponent}
          </Text>
          <Text style={p.quiet}>
            {x.chances}% · {formatDate(x.playedAt)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  focus: { fontFamily: font.serif, fontSize: 21, lineHeight: 28, color: color.text },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginTop: space(1) },
  position: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space(3), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  opponent: { flexShrink: 1, fontFamily: font.sans, fontSize: 15, color: color.text },
});
