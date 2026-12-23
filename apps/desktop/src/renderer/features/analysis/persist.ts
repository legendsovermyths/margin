import { createTree, pathFromIndexes, pathToIndexes, pgnToTree, treeToPgn } from '@margin/core/analysis/tree';
import { saveChapter } from './studies';
import { useBoard, type AnalysisSource } from './store';

// Keeps the board's work safe for as long as the app runs, whichever screen is open.
// Study chapters are saved on every edit. Any other board is remembered on this
// computer and is there again at the next start.

const KEY = 'margin.analysis.board';

interface SavedBoard {
  pgn: string;
  at: number[];
  source: AnalysisSource;
  orientation: 'white' | 'black';
}

function restoreBoard(): void {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as SavedBoard;
    const tree = pgnToTree(saved.pgn);
    if (!tree) return;
    const root = tree.root.children.length || tree.headers.FEN ? tree.root : createTree();
    root.comment = tree.root.comment;
    root.shapes = tree.root.shapes;
    useBoard.setState({ root, headers: tree.headers, path: pathFromIndexes(root, saved.at), source: saved.source, orientation: saved.orientation });
  } catch (e) {
    console.warn('[analysis] could not restore the last board:', (e as Error).message);
  }
}

function saveBoard(): void {
  const s = useBoard.getState();
  if (s.source.kind === 'chapter') return;
  const saved: SavedBoard = { pgn: treeToPgn(s.root, s.headers), at: pathToIndexes(s.root, s.path), source: s.source, orientation: s.orientation };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch (e) {
    console.warn('[analysis] could not remember the board:', (e as Error).message);
  }
}

restoreBoard();

let timer: ReturnType<typeof setTimeout> | undefined;
const flush = () => {
  if (timer === undefined) return;
  clearTimeout(timer);
  timer = undefined;
  saveBoard();
};
window.addEventListener('pagehide', flush);

useBoard.subscribe((s, prev) => {
  if (s.source.kind !== 'chapter') {
    clearTimeout(timer);
    timer = setTimeout(flush, 300);
    return;
  }
  // A different source means a chapter was opened, not edited.
  if (s.source !== prev.source || (s.root === prev.root && s.orientation === prev.orientation)) return;
  const { studyId, chapterId } = s.source;
  if (!studyId || !chapterId) return;
  saveChapter(studyId, chapterId, { pgn: treeToPgn(s.root, s.headers), orientation: s.orientation }).catch((e: Error) => console.error('[analysis] could not save the chapter:', e));
});
