import { beforeEach, describe, expect, it } from 'vitest';
import { nodeAt, pgnToTree, type Path } from '@margin/core/analysis/tree';
import { useBoard } from './board';
import { foldedText, isFolded, resetFolds, toggleFold, useFolds, variationOf } from './tools';

const uciPath = (moves: string[]): Path => {
  const { root } = useBoard.getState();
  let n = root;
  return moves.map((san) => {
    n = n.children.find((c) => c.san === san)!;
    return n.id;
  });
};
const folded = (at: Path, setting = false) => isFolded(at, useBoard.getState().path, useFolds.getState().byHand, setting);

describe('folding variations', () => {
  beforeEach(() => {
    resetFolds();
    useBoard.getState().load(pgnToTree('1. e4 e5 (1... c5 2. Nf3 d6 (2... Nc6 3. d4) 3. d4) (1... e6) 2. Nf3 *')!.root, { path: [] });
  });

  it('follows the setting until a variation is folded or opened by hand', () => {
    const c5 = uciPath(['e4', 'c5']);
    expect([folded(c5), folded(c5, true)]).toEqual([false, true]);
    toggleFold(c5, false);
    expect(folded(c5, true)).toBe(false);
  });

  it('never hides the current move, and folding from inside steps back to the first move', () => {
    const c5 = uciPath(['e4', 'c5']);
    useBoard.getState().goto(uciPath(['e4', 'c5', 'Nf3']));
    expect(folded(c5, true)).toBe(false);
    toggleFold(c5, true);
    expect(useBoard.getState().path).toEqual(c5);
    expect(folded(c5)).toBe(true);
  });

  it('finds the innermost variation of a move, when there is something in it to fold', () => {
    const { root } = useBoard.getState();
    expect(variationOf(root, uciPath(['e4', 'e5', 'Nf3']))).toBeUndefined();
    expect(variationOf(root, uciPath(['e4', 'e6']))).toBeUndefined();
    expect(variationOf(root, uciPath(['e4', 'c5', 'Nf3', 'd6']))).toEqual(uciPath(['e4', 'c5']));
    expect(variationOf(root, uciPath(['e4', 'c5', 'Nf3', 'Nc6', 'd4']))).toEqual(uciPath(['e4', 'c5', 'Nf3', 'Nc6']));
    expect(foldedText(nodeAt(root, uciPath(['e4', 'c5']))!)).toBe('5 more moves');
  });
});
