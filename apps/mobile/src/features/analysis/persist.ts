import { AppState } from 'react-native';
import { keepWork, restoreBoard, type SavedBoard } from '@margin/app/analysis/persist';
import { setPractiseStorage } from '@margin/app/analysis/practise';
import { getStore } from '../../data/store';
import { saveChapter } from './studies';

const KEY = 'analysis.board';

/** Put back the board from last time, and keep its work from now on. */
export async function initBoard(): Promise<void> {
  const store = await getStore();
  setPractiseStorage(store);
  try {
    const saved = await store.getMeta<SavedBoard>(KEY);
    if (saved) restoreBoard(saved);
  } catch (e) {
    console.warn('[analysis] could not restore the last board:', (e as Error).message);
  }
  const flush = keepWork({
    save: (board) => store.putMeta(KEY, board).catch((e: Error) => console.warn('[analysis] could not remember the board:', e.message)),
    saveChapter,
  });
  // iOS may close the app any time after it leaves the screen.
  AppState.addEventListener('change', (st) => st !== 'active' && flush());
}
