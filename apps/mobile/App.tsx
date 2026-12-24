import { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native';
import { useMarginFonts } from './src/design/fonts';
import { SheetHost } from './src/design/sheet';
import { color } from './src/design/tokens';
import { initData, initSync } from './src/sync';
import { initBoard } from './src/features/analysis/persist';
import { RootNavigator } from './src/navigation/RootNavigator';

export default function App() {
  const fonts = useMarginFonts();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void initData()
      .then(initBoard)
      .then(() => setReady(true))
      .then(() => initSync())
      .catch((e: Error) => console.warn('[startup]', e.message));
  }, []);
  return (
    <GestureHandlerRootView style={s.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        {fonts && ready && <RootNavigator />}
        {fonts && <SheetHost />}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const s = StyleSheet.create({ root: { flex: 1, backgroundColor: color.bg } });
