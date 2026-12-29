import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { milestones, type Milestone } from '@margin/core/journey/milestones';
import { ratedGames, type ChesscomStats } from '@margin/core/journey/ratings';
import type { Kept } from '@margin/core/sync/records';
import { CHESSCOM_STATS, type Seen } from '@margin/app/journey/journey';
import { getStore } from '../../data/store';
import { loadSettings, updateSettings, useSettings } from '../../data/settings';
import { importChessCom } from '../library/importer';

/**
 * Tells you of a new peak or streak while the app is closed. iOS decides when a
 * background task may run, usually a few times a day, so it can come hours
 * late. Off until it is asked for, and set for each device by itself.
 */
const TASK = 'margin.milestones';
/** When it was turned on: only what happens from then on is news. */
const TOLD = 'journey.told';
const EVERY_MINUTES = 60;

/** Fetch the latest games and tell of the weightiest thing they brought, if any. */
export async function checkForMilestones(): Promise<Milestone | undefined> {
  const store = await getStore();
  await loadSettings();
  const username = useSettings.getState().values.chesscomUsername as string | undefined;
  if (!username) return undefined;
  const seen = (await store.getMeta<Kept<Seen>>('journey.seen'))?.value.upTo ?? 0;
  // Games already here were told of by an earlier look, or shown by the app itself.
  const had = (await store.allGames()).filter((g) => g.myColor).map((g) => g.playedAt);
  const told = Math.max((await store.getMeta<number>(TOLD)) ?? Date.now(), seen, ...had);
  // Two months: the last game of one can have been played after the last look at it.
  await importChessCom(username, 2);
  const games = (await store.allGames()).filter((g) => g.myColor);
  const chesscom = await store.getMeta<ChesscomStats>(CHESSCOM_STATS);
  const fresh = milestones(ratedGames(games), games, [], chesscom).filter((m) => m.at > told);
  return fresh.sort((a, b) => b.weight - a.weight || b.at - a.at)[0];
}

// The system starts the app without a screen to run this, so it is defined as the app loads.
TaskManager.defineTask(TASK, async () => {
  try {
    const m = await checkForMilestones();
    if (m) await Notifications.scheduleNotificationAsync({ content: { title: m.title, body: m.text, data: { gameId: m.gameId } }, trigger: null });
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (e) {
    console.warn('[notify]', (e as Error).message);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Turn it on or off. Returns what iOS doesn't allow, when that keeps it off. */
export async function setNotify(on: boolean): Promise<'notifications' | 'background' | undefined> {
  if (!on) {
    await updateSettings({ notifyMilestones: false });
    if (await TaskManager.isTaskRegisteredAsync(TASK)) await BackgroundTask.unregisterTaskAsync(TASK);
    return undefined;
  }
  const { granted } = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
  if (!granted) return 'notifications';
  if ((await BackgroundTask.getStatusAsync()) === BackgroundTask.BackgroundTaskStatus.Restricted) return 'background';
  await (await getStore()).putMeta(TOLD, Date.now());
  await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: EVERY_MINUTES });
  await updateSettings({ notifyMilestones: true });
  return undefined;
}

/** Open the game a notification was about: the one that started the app, and any while it runs. */
export function onNotificationOpened(open: (gameId: string) => void): () => void {
  const take = (r: Notifications.NotificationResponse | null) => {
    const id = r?.notification.request.content.data?.gameId;
    if (typeof id !== 'string') return;
    Notifications.clearLastNotificationResponse();
    open(id);
  };
  take(Notifications.getLastNotificationResponse());
  const sub = Notifications.addNotificationResponseReceivedListener(take);
  return () => sub.remove();
}
