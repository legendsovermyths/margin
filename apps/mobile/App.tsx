import { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useMarginFonts } from './src/design/fonts';
import { color, font, space } from './src/design/tokens';
import { initSync } from './src/sync';
import { AccountScreen } from './src/account/AccountScreen';
import { ReviewSpike } from './src/spike/ReviewSpike';
import { PuzzleSpike } from './src/spike/PuzzleSpike';

// Temporary shell for the spike screens; the real navigation comes with the screens.
const TABS = ['Review', 'Puzzles', 'Account'] as const;
type Tab = (typeof TABS)[number];

export default function App() {
  const fonts = useMarginFonts();
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>('Review');
  useEffect(() => {
    void initSync()
      .catch((e: Error) => console.warn('[sync]', e.message))
      .finally(() => setReady(true));
  }, []);

  return (
    <GestureHandlerRootView style={s.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <SafeAreaView style={s.root} edges={['top']}>
          {fonts && ready && (
            <>
              <View style={s.tabs}>
                {TABS.map((t) => (
                  <Pressable key={t} testID={`tab-${t}`} onPress={() => setTab(t)} style={s.tab}>
                    <Text style={[s.tabText, tab === t && s.tabActive]}>{t}</Text>
                  </Pressable>
                ))}
              </View>
              {tab === 'Review' && <ReviewSpike />}
              {tab === 'Puzzles' && <PuzzleSpike />}
              {tab === 'Account' && <AccountScreen />}
            </>
          )}
        </SafeAreaView>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  tabs: { flexDirection: 'row', gap: space(5), paddingHorizontal: space(4), paddingVertical: space(3), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  tab: { paddingVertical: space(1) },
  tabText: { fontFamily: font.sansMedium, fontSize: 15, color: color.text3 },
  tabActive: { color: color.text },
});
