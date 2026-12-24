import { createTree, pathFromIndexes, pathToIndexes, pgnToTree, treeToPgn } from '@margin/core/analysis/tree';
import type { StudyChapter } from '../db/rows';
import { useBoard, type AnalysisSource } from './board';

/** A board that belongs to no study, remembered on this device. */
export interface SavedBoard {
  pgn: string;
  /** The current move, as positions among siblings (tree ids don't survive a restart). */
  at: number[];
  source: AnalysisSource;
  orientation: 'white' | 'black';
}

export interface BoardStorage {
  save(board: SavedBoard): void | Promise<void>;
  saveChapter(studyId: string, chapterId: string, patch: Pick<StudyChapter, 'pgn' | 'orientation'>): Promise<void>;
}

/** Put a remembered board back. */
export function restoreBoard(saved: SavedBoard): void {
  const tree = pgnToTree(saved.pgn);
  if (!tree) return;
  const { root } = tree;
  useBoard.setState({ root: root.children.length || tree.headers.FEN ? root : { ...createTree(), comment: root.comment, shapes: root.shapes }, headers: tree.headers, path: pathFromIndexes(root, saved.at), source: saved.source, orientation: saved.orientation });
}

/**
 * Keep the board's work safe for as long as the app runs, whichever screen is
 * open: study chapters are saved on every edit, any other board shortly after
 * one. Returns a function that saves at once, for when the app may be closed.
 */
export function keepWork(storage: BoardStorage): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    const s = useBoard.getState();
    if (s.source.kind === 'chapter') return;
    const { marks: _byNodeId, ...source } = s.source;
    void storage.save({ pgn: treeToPgn(s.root, s.headers), at: pathToIndexes(s.root, s.path), source, orientation: s.orientation });
  };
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
    storage.saveChapter(studyId, chapterId, { pgn: treeToPgn(s.root, s.headers), orientation: s.orientation }).catch((e: Error) => console.error('[analysis] could not save the chapter:', e));
  });
  return flush;
}
