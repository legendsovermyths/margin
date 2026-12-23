import { beforeEach, describe, expect, it, vi } from 'vitest';
import { countNodes, createTree, nodeAt } from '@margin/core/analysis/tree';
import { keepPreview, undoStep, useBoard, useCompare, usePreview } from './board';
import { keepWork, restoreBoard, type SavedBoard } from './persist';

const board = () => useBoard.getState();
const line = (ucis: string) => ucis.split(' ').forEach((u) => board().play(u));

beforeEach(() => {
  board().load(createTree());
  useBoard.setState({ history: { past: [], future: [] } });
});

describe('the board', () => {
  it('previews without touching the tree, and keeps only what is on the board', () => {
    line('e2e4 e7e5');
    const { root, path } = board();
    usePreview.getState().pin({ base: path, ucis: ['g1f3', 'b8c6', 'f1b5'], at: 2 });
    usePreview.getState().step(-1);
    expect(board().root).toBe(root);
    keepPreview();
    expect(nodeAt(board().root, board().path)!.san).toBe('Nf3');
    expect(usePreview.getState().pinned).toBeUndefined();
    board().undo();
    expect(board().root).toBe(root);
  });

  it('adds several lines in one step, into branches that exist too', () => {
    line('e2e4 e7e5');
    const { path } = board();
    board().addLines(path, [['g1f3', 'b8c6'], ['g1f3', 'g8f6'], ['f1c4']]);
    expect(countNodes(board().root)).toBe(7);
    expect(board().path).toBe(path);
    board().undo();
    expect(countNodes(board().root)).toBe(3);
  });

  it('undoes the reply together with your move while playing', () => {
    line('e2e4 e7e5 g1f3 b8c6');
    undoStep('w');
    expect(board().path).toHaveLength(2);
  });

  it('leaves a comparison behind when another board is loaded', () => {
    useCompare.getState().start({ base: [], prefix: [], fen: board().root.fen, earlier: [], moves: ['e2e4'] });
    board().load(createTree());
    expect(useCompare.getState().set).toBeUndefined();
  });
});

describe('keeping work', () => {
  it('saves chapters on every edit, and any other board so it can be put back', () => {
    vi.useFakeTimers();
    const saved: SavedBoard[] = [];
    const chapters: string[] = [];
    const flush = keepWork({ save: (b) => void saved.push(b), saveChapter: async (_s, id, p) => void chapters.push(`${id} ${p.pgn.includes('d4')}`) });
    line('e2e4 c7c5');
    board().goto(board().path.slice(0, 1));
    flush();
    expect(saved).toHaveLength(1);

    board().load(createTree(), { source: { kind: 'chapter', studyId: 's', chapterId: 'a' } });
    expect(chapters).toEqual([]);
    line('d2d4');
    board().load(createTree(), { source: { kind: 'chapter', studyId: 's', chapterId: 'b' } });
    expect(chapters).toEqual(['a true']);
    vi.advanceTimersByTime(1000);
    expect(saved).toHaveLength(1);

    restoreBoard(saved[0]!);
    expect(nodeAt(board().root, board().path)!.san).toBe('e4');
    expect(countNodes(board().root)).toBe(3);
    vi.useRealTimers();
  });
});
