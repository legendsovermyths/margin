import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pgnToTree } from '@margin/core/analysis/tree';
import { sanOfUci } from '@margin/core/chess/position';
import type { EngineEval } from '@margin/core/types';
import type { StudyReviewRow, StudyRow } from '../db/rows';
import { useBoard } from './board';
import type { ExplainEngine } from './explain';
import { boardFind, boardRecall, dueByStudy, goalResult, practiseSummary, practiseView, setPractiseStorage, startDue, usePractise } from './practise';

const reviews = new Map<string, StudyReviewRow>();
let studies: StudyRow[] = [];
setPractiseStorage({
  allStudies: async () => studies,
  allStudyReviews: async () => [...reviews.values()],
  getStudyReview: async (id) => reviews.get(id),
  putStudyReview: async (r) => void reviews.set(r.id, r),
  deleteStudyReview: async (id) => void reviews.delete(id),
});

const source = { kind: 'chapter' as const, studyId: 's', chapterId: 'c' };
const PGN = '1. e4 e5 (1... c5 2. Nf3) 2. Nf3 (2. Bc4) Nc6 *';
const P = () => usePractise.getState();
const now = () => practiseView(P().session)!;
const uciOf = (san: string) => ({ e4: 'e2e4', d4: 'd2d4', Nf3: 'g1f3', Bc4: 'f1c4' })[san]!;
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  P().stop();
  reviews.clear();
  useBoard.getState().load(pgnToTree(PGN)!.root, { source });
});

describe('recalling a chapter', () => {
  it('goes through your moves, and brings back only what you missed', async () => {
    vi.useFakeTimers();
    P().start(boardRecall(useBoard.getState().root, source, 'white'));
    expect(now()).toMatchObject({ open: true, progress: '1 of 3', task: "Play White's move from the chapter" });
    P().play(uciOf('d4'), undefined);
    expect(P().session).toMatchObject({ phase: 'wrong', missed: true });
    P().retry();
    P().play(uciOf('e4'), undefined);
    vi.advanceTimersByTime(1000);
    expect(now().progress).toBe('2 of 3');
    // Another move of the chapter is not the answer, but not a miss either.
    P().play(uciOf('Bc4'), undefined);
    expect(P().session).toMatchObject({ phase: 'wrong', missed: false });
    P().retry();
    P().play(uciOf('Nf3'), undefined);
    vi.advanceTimersByTime(1000);
    P().play(uciOf('Nf3'), undefined);
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();
    expect(P().session).toMatchObject({ phase: 'finished', right: 2 });
    expect(practiseSummary(P().session!)).toBe('2 of 3 right the first time. The one you missed comes back tomorrow.');
    await settle();
    expect([...reviews.values()]).toMatchObject([{ kind: 'recall', step: 0 }]);
  });

  it('ends when the board changes, and leaves the analysis as it was', () => {
    const { root } = useBoard.getState();
    P().start(boardRecall(root, source, 'white'));
    P().play(uciOf('d4'), undefined);
    expect(useBoard.getState().root).toBe(root);
    useBoard.getState().load(pgnToTree('1. c4 *')!.root);
    expect(P().session).toBeUndefined();
  });
});

describe('finding a move', () => {
  const ev = (cp: number, pv: string): EngineEval => ({ engine: 't', version: '1', limits: { nodes: 1 }, multipv: 3, depth: 9, lines: [{ rank: 1, cpWhite: cp, pvUci: pv.split(' ') }] });
  const engine: ExplainEngine = {
    budget: { limits: { nodes: 1 }, multipv: 3 },
    version: '1',
    evaluate: async (ps) => ps.map((p) => (p.fenKey.includes('4P3') ? ev(30, 'e7e5 g1f3') : p.fenKey.includes('6P1') ? ev(-150, 'd7d5 h2h3') : ev(30, 'e2e4 e7e5'))),
    probeTablebase: async () => null,
  };
  it('takes any sound move, and says nothing about the better one after a bad one', async () => {
    P().start(boardFind(useBoard.getState().root, [], source, 'white'));
    P().play('g2g4', engine);
    expect(P().session!.phase).toBe('checking');
    await vi.waitFor(() => expect(P().session!.phase).toBe('wrong'));
    expect(P().session!.message).not.toContain('e4');
    P().retry();
    P().play('e2e4', engine);
    await vi.waitFor(() => expect(P().session!.phase).toBe('right'));
    expect(P().session!.right).toBe(0);
    expect([...reviews.values()]).toMatchObject([{ kind: 'find' }]);
  });
  it('drops an answer that comes after you left', async () => {
    P().start(boardFind(useBoard.getState().root, [], source, 'white'));
    P().play('g2g4', engine);
    P().stop();
    await settle();
    await settle();
    expect(P().session).toBeUndefined();
    expect(reviews.size).toBe(0);
  });
});

describe('what is due', () => {
  it('counts existing chapters only, and lets go of positions edited out', async () => {
    P().start(boardRecall(useBoard.getState().root, source, 'white'));
    P().show(undefined);
    P().next();
    P().show(undefined);
    await settle();
    expect(reviews.size).toBe(2);
    for (const r of reviews.values()) r.dueAt = 1;
    const orphan = { ...[...reviews.values()][0]!, id: 'x', studyId: 'gone' };
    reviews.set('x', orphan);
    studies = [{ id: 's', name: 'S', createdAt: 0, updatedAt: 0, chapters: [{ id: 'c', name: 'C', pgn: '1. e4 c5 2. Nf3 *', orientation: 'white' }] }];
    expect(dueByStudy(studies, [...reviews.values()], 2).get('s')).toHaveLength(2);
    expect(await startDue()).toBe(1);
    expect(sanOfUci(now().item.fen, now().item.answer!)).toBe('e4');
    expect(reviews.size).toBe(2);
  });
});

it('tells how playing a position out went', () => {
  const mated = 'R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1';
  expect(goalResult(mated, 'w', 'win')).toBe('Checkmate: you did it');
  expect(goalResult(mated, 'b', 'hold')).toBe('Checkmate: it did not hold');
  expect(goalResult('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', 'w', 'win')).toBe('Stalemate: not the win you were after');
  expect(goalResult('8/8/4k3/8/8/4K3/4P3/8 w - - 0 1', 'w', 'win')).toBeUndefined();
});
