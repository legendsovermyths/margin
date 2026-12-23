import { describe, expect, it } from 'vitest';
import { mainlinePath, pgnToTree } from '../analysis/tree';
import { sanOfUci } from '../chess/position';
import { REVIEW_STEPS_DAYS } from './puzzles';
import { afterPractice, findItem, recallItems, reviewId, reviewItems, type PracticeItem, type StudyReview } from './studyPractice';
import { fenKey } from '../chess/position';

const DAY = 86_400_000;
const place = { studyId: 's', chapterId: 'c', orientation: 'white' as const };
const tree = (pgn: string) => pgnToTree(pgn)!.root;
const asked = (items: PracticeItem[]) => items.map((i) => sanOfUci(i.fen, i.answer!));

describe('recallItems', () => {
  const root = tree('1. e4 (1. d4 d5) e5 (1... c5 2. Nf3 {Open Sicilian next} d6 3. d4) 2. Nf3 (2. Bc4) Nc6 3. Bb5 *');
  it('asks for your main moves against every reply, and never for your sidelines', () => {
    const items = recallItems(root, 'w', place);
    expect(asked(items)).toEqual(['e4', 'Nf3', 'Bb5', 'Nf3', 'd4']);
    expect(items[1]!.also!.map((u) => sanOfUci(items[1]!.fen, u))).toEqual(['Bc4']);
    expect(items[3]).toMatchObject({ note: 'Open Sicilian next', side: 'w', studyId: 's' });
    expect(items[3]!.earlier.map((m) => m.san)).toEqual(['e4', 'c5']);
  });
  it("asks for the other side's moves too", () => {
    expect(asked(recallItems(root, 'b', place))).toEqual(['e5', 'Nc6', 'd5']);
  });
  it('asks a transposed position once', () => {
    const t = tree('1. d4 Nf6 (1... e6 2. c4 Nf6 3. Nc3 Bb4) 2. c4 e6 3. Nc3 Bb4 *');
    expect(asked(recallItems(t, 'w', place))).toEqual(['d4', 'c4', 'Nc3', 'c4']);
  });
});

describe('reviewItems', () => {
  const review = (fen: string, kind: 'recall' | 'find' = 'recall'): StudyReview => {
    const r = { studyId: 's', chapterId: 'c', kind, fenKey: fenKey(fen) };
    return { ...r, id: reviewId(r), step: 0, dueAt: 0 };
  };
  it('follows the chapter as it is edited, and reports what is gone', () => {
    const old = recallItems(tree('1. e4 e5 2. Nf3 *'), 'w', place);
    const now = tree('1. e4 e5 2. Bc4 *');
    const [first, changed, gone] = reviewItems(now, [review(old[0]!.fen), review(old[1]!.fen), review('8/8/8/8/8/8/8/K1k5 w - - 0 1')], 'white');
    expect(asked([first!, changed!])).toEqual(['e4', 'Bc4']);
    expect(gone).toBeUndefined();
    // The line was cut short: there is no move left to recall, but still one to find.
    const last = tree('1. e4 e5 *');
    const end = findItem(last, mainlinePath(last), place)!;
    expect(reviewItems(last, [review(end.fen), review(end.fen, 'find')], 'white').map((x) => x?.kind)).toEqual([undefined, 'find']);
  });
});

describe('afterPractice', () => {
  const item = recallItems(tree('1. e4 *'), 'w', place)[0]!;
  it('brings a miss back tomorrow, spaces it out, and lets it go in the end', () => {
    let r = afterPractice(item, undefined, false, 0)!;
    expect(r).toMatchObject({ step: 0, dueAt: DAY, kind: 'recall' });
    for (const days of REVIEW_STEPS_DAYS.slice(1)) {
      const at = r.dueAt;
      r = afterPractice(item, r, true, at)!;
      expect(r.dueAt - at).toBe(days * DAY);
    }
    expect(afterPractice(item, r, true, r.dueAt)).toBeNull();
  });
  it('changes nothing for a first success, one ahead of time, or a board that is not saved', () => {
    expect(afterPractice(item, undefined, true, 0)).toBeUndefined();
    const r = afterPractice(item, undefined, false, 0)!;
    expect(afterPractice(item, r, true, DAY - 1)).toBeUndefined();
    expect(afterPractice(item, r, false, DAY - 1)).toMatchObject({ step: 0, dueAt: 2 * DAY - 1 });
    expect(afterPractice({ ...item, studyId: undefined }, undefined, false, 0)).toBeUndefined();
  });
});
