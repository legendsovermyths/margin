import { StyleSheet, Text, View } from 'react-native';
import { DarkTheme, NavigationContainer, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Icon, type IconName } from '../design/icons';
import { color, font, space } from '../design/tokens';
import { LibraryScreen } from '../features/library/LibraryScreen';
import { ImportScreen } from '../features/library/ImportScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { ReviewScreen } from '../features/review/ReviewScreen';
import { AnalysisScreen } from '../features/analysis/AnalysisScreen';
import { BoardEditorScreen } from '../features/analysis/BoardEditorScreen';
import { StudiesScreen } from '../features/analysis/StudiesScreen';
import { BoardViewScreen, LoadPositionScreen, MoveNoteScreen } from '../features/analysis/sheets';
import type { RootStackParams, TabParams } from './types';

const theme: Theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: color.bg, card: color.bg, text: color.text, border: color.rule, primary: color.text, notification: color.accent },
};

const Stack = createNativeStackNavigator<RootStackParams>();
const Tabs = createBottomTabNavigator<TabParams>();

const TAB_ICON: Record<keyof TabParams, IconName> = { Games: 'games', Tactics: 'tactics', Analysis: 'analysis', Settings: 'settings' };

function Later({ title, children }: { title: string; children: string }) {
  return (
    <View style={s.later}>
      <Text style={s.laterTitle}>{title}</Text>
      <Text style={s.laterText}>{children}</Text>
    </View>
  );
}

const TacticsLater = () => <Later title="Tactics">Puzzles come to the phone next. Your attempts and rating from the desktop are already synced here.</Later>;

function TabsScreen() {
  return (
    <Tabs.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: color.text,
        tabBarInactiveTintColor: color.text3,
        tabBarStyle: { backgroundColor: color.bg, borderTopColor: color.rule, borderTopWidth: StyleSheet.hairlineWidth },
        tabBarLabelStyle: { fontFamily: font.sansMedium, fontSize: 11 },
        tabBarIcon: ({ color: c }) => <Icon name={TAB_ICON[route.name]} color={c} size={22} />,
        sceneStyle: { backgroundColor: color.bg },
      })}
    >
      <Tabs.Screen name="Games" component={LibraryScreen} />
      <Tabs.Screen name="Tactics" component={TacticsLater} />
      <Tabs.Screen name="Analysis" component={AnalysisScreen} />
      <Tabs.Screen name="Settings" component={SettingsScreen} />
    </Tabs.Navigator>
  );
}

export function RootNavigator() {
  return (
    <NavigationContainer theme={theme}>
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
        <Stack.Screen name="Review" component={ReviewScreen} options={{ title: '', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="Import" component={ImportScreen} options={{ title: 'Import games', presentation: 'modal', headerShown: true }} />
        <Stack.Screen name="Studies" component={StudiesScreen} options={{ title: 'Studies', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="BoardEditor" component={BoardEditorScreen} options={{ title: 'Set up a position', headerBackButtonDisplayMode: 'minimal' }} />
        <Stack.Screen name="LoadPosition" component={LoadPositionScreen} options={{ title: 'Load a position or game', presentation: 'modal' }} />
        <Stack.Screen name="MoveNote" component={MoveNoteScreen} options={{ title: 'Note', presentation: 'formSheet', sheetAllowedDetents: [0.5, 1], sheetGrabberVisible: true }} />
        <Stack.Screen name="BoardView" component={BoardViewScreen} options={{ title: 'Show on the board', presentation: 'formSheet', sheetAllowedDetents: [0.7, 1], sheetGrabberVisible: true }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const s = StyleSheet.create({
  later: { flex: 1, paddingHorizontal: space(6), paddingTop: space(24), gap: space(2) },
  laterTitle: { fontFamily: font.serifMedium, fontSize: 24, color: color.text },
  laterText: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
});
