import { useCallback, useRef } from 'react';
import { DarkTheme, NavigationContainer, createNavigationContainerRef, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Icon, type IconName } from '../design/icons';
import { color, font } from '../design/tokens';
import { LibraryScreen } from '../features/library/LibraryScreen';
import { ImportScreen } from '../features/library/ImportScreen';
import { onNotificationOpened } from '../features/you/notify';
import { YouScreen } from '../features/you/YouScreen';
import { HowYouPlayScreen } from '../features/you/HowYouPlayScreen';
import { StatsScreen } from '../features/you/StatsScreen';
import { MilestonesScreen } from '../features/you/MilestonesScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { ReviewScreen } from '../features/review/ReviewScreen';
import { SummaryScreen } from '../features/review/SummaryScreen';
import { PuzzleProgressScreen, TacticsScreen } from '../features/tactics/TacticsScreen';
import { PatternsScreen } from '../features/patterns/PatternsScreen';
import { TrainingSetupScreen } from '../features/tactics/SetupScreen';
import { AnalysisScreen } from '../features/analysis/AnalysisScreen';
import { BoardEditorScreen } from '../features/analysis/BoardEditorScreen';
import { StudiesScreen } from '../features/analysis/StudiesScreen';
import { BoardViewScreen, LoadPositionScreen, MoveNoteScreen, PanelsScreen } from '../features/analysis/sheets';
import { TAB_BAR_STYLE } from './tabBar';
import type { RootStackParams, TabParams } from './types';

const theme: Theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: color.bg, card: color.bg, text: color.text, border: color.rule, primary: color.text, notification: color.accent },
};

const nav = createNavigationContainerRef<RootStackParams>();

const Stack = createNativeStackNavigator<RootStackParams>();
const Tabs = createBottomTabNavigator<TabParams>();

const TAB_ICON: Record<keyof TabParams, IconName> = { Games: 'games', Tactics: 'tactics', Analysis: 'analysis', You: 'you' };
/** What the tabs are called; the route names stay as the code knows them. */
const TAB_LABEL: Record<keyof TabParams, string> = { Games: 'Games', Tactics: 'Puzzles', Analysis: 'Board', You: 'You' };


function TabsScreen() {
  return (
    <Tabs.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: color.text,
        tabBarInactiveTintColor: color.text3,
        tabBarStyle: TAB_BAR_STYLE,
        tabBarLabelStyle: { fontFamily: font.sansMedium, fontSize: 11 },
        tabBarIcon: ({ color: c }) => <Icon name={TAB_ICON[route.name]} color={c} size={24} />,
        tabBarLabel: TAB_LABEL[route.name],
        sceneStyle: { backgroundColor: color.bg },
      })}
    >
      <Tabs.Screen name="Games" component={LibraryScreen} />
      <Tabs.Screen name="Tactics" component={TacticsScreen} />
      <Tabs.Screen name="Analysis" component={AnalysisScreen} />
      <Tabs.Screen name="You" component={YouScreen} />
    </Tabs.Navigator>
  );
}

export function RootNavigator() {
  const listening = useRef(false);
  const ready = useCallback(() => {
    if (listening.current) return;
    listening.current = true;
    onNotificationOpened((gameId) => nav.navigate('Summary', { gameId }));
  }, []);
  return (
    <NavigationContainer theme={theme} ref={nav} onReady={ready}>
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: color.bg },
          headerTintColor: color.text,
          headerTitleStyle: { fontFamily: font.sansMedium, fontSize: 16 },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: color.bg },
        }}
      >
        <Stack.Screen name="Tabs" component={TabsScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Summary" component={SummaryScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Review" component={ReviewScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Import" component={ImportScreen} options={{ title: 'Import games', presentation: 'modal', headerShown: true }} />
        <Stack.Screen name="Studies" component={StudiesScreen} options={{ title: 'Studies', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="BoardEditor" component={BoardEditorScreen} options={{ title: 'Set up a position', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="LoadPosition" component={LoadPositionScreen} options={{ title: 'Load a position or game', presentation: 'modal' }} />
        <Stack.Screen name="MoveNote" component={MoveNoteScreen} options={{ title: 'Note', presentation: 'formSheet', sheetAllowedDetents: [0.5, 1], sheetGrabberVisible: true }} />
        <Stack.Screen name="TrainingSetup" component={TrainingSetupScreen} options={{ title: 'What to practise', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="PuzzleProgress" component={PuzzleProgressScreen} options={{ title: 'Progress', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="Patterns" component={PatternsScreen} options={{ title: 'Patterns', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="HowYouPlay" component={HowYouPlayScreen} options={{ title: 'How you play', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="Stats" component={StatsScreen} options={{ title: 'Statistics', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="Milestones" component={MilestonesScreen} options={{ title: 'Milestones', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="BoardView" component={BoardViewScreen} options={{ title: 'Show on the board', presentation: 'formSheet', sheetAllowedDetents: [0.7, 1], sheetGrabberVisible: true }} />
        {/* The small detent stops under the board, which stays undimmed and playable while the panels follow it. */}
        <Stack.Screen
          name="AnalysisPanels"
          component={PanelsScreen}
          options={{
            headerShown: false,
            presentation: 'formSheet',
            sheetAllowedDetents: [0.38, 0.9],
            sheetLargestUndimmedDetentIndex: 0,
            sheetGrabberVisible: true,
            contentStyle: { backgroundColor: color.surface },
          }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

