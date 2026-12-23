import { keepWork, restoreBoard, type SavedBoard } from '@margin/app/analysis/persist';
import { saveChapter } from './studies';

const KEY = 'margin.analysis.board';

try {
  const raw = localStorage.getItem(KEY);
  if (raw) restoreBoard(JSON.parse(raw) as SavedBoard);
} catch (e) {
  console.warn('[analysis] could not restore the last board:', (e as Error).message);
}

const flush = keepWork({
  save(board) {
    try {
      localStorage.setItem(KEY, JSON.stringify(board));
    } catch (e) {
      console.warn('[analysis] could not remember the board:', (e as Error).message);
    }
  },
  saveChapter,
});
window.addEventListener('pagehide', flush);
