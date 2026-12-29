import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Icon } from '../../design/icons';
import { color, font, radius, space } from '../../design/tokens';
import type { RootStackParams } from '../../navigation/types';
import { sawMilestone, useJourney } from './useJourney';

/** The best news since you last looked, once. */
export function FreshCard() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const m = useJourney()?.journey.fresh;
  if (!m) return null;
  return (
    <View style={s.card} testID="fresh-milestone">
      <Pressable
        accessibilityRole="button"
        style={({ pressed }) => [s.main, pressed && s.pressed]}
        onPress={() => {
          void sawMilestone(m.at);
          nav.navigate('Summary', { gameId: m.gameId });
        }}
      >
        <Text style={s.title}>{m.title}</Text>
        <Text style={s.text}>{m.text}</Text>
      </Pressable>
      <Pressable accessibilityLabel="Dismiss" accessibilityRole="button" hitSlop={12} onPress={() => void sawMilestone(m.at)} testID="dismiss-milestone">
        <Icon name="close" color={color.text3} size={18} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: space(3), marginHorizontal: space(5), marginTop: space(4), padding: space(4), borderRadius: radius.sheet, backgroundColor: color.surface },
  main: { flex: 1, gap: 2 },
  pressed: { opacity: 0.7 },
  title: { fontFamily: font.serifMedium, fontSize: 28, lineHeight: 34, color: color.text },
  text: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
});
