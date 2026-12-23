import { describe, expect, it } from 'vitest';
import {
  addLine,
  bookmarks,
  addMove,
  countNodes,
  createTree,
  deleteAt,
  forkPath,
  isMainline,
  mainlinePath,
  moveNumberOf,
  nodeAt,
  nullMoveFen,
  pathFromIndexes,
  pathToIndexes,
  pgnToTree,
  promoteToMainline,
  promoteVariation,
  treeToPgn,
} from './tree';

describe('analysis tree', () => {
  it('adds moves, reuses transposed children and branches variations', () => {
    const root = createTree();
    const p1 = addLine(root, [], ['e2e4', 'e7e5', 'g1f3']);
    expect(p1).toHaveLength(3);
    expect(nodeAt(root, p1)!.san).toBe('Nf3');
    // Same move again reuses the node.
    expect(addMove(root, p1.slice(0, 2), 'g1f3')).toEqual(p1);
    // A different move becomes a variation.
    const v = addMove(root, p1.slice(0, 2), 'f1c4')!;
    expect(nodeAt(root, p1.slice(0, 2))!.children.map((c) => c.san)).toEqual(['Nf3', 'Bc4']);
    expect(isMainline(root, v)).toBe(false);
    expect(mainlinePath(root)).toEqual(p1);
    expect(addMove(root, [], 'e2e5')).toBeUndefined();
    expect(countNodes(root)).toBe(5);
  });
  it('handles castling in standard UCI', () => {
    const root = createTree('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const p = addMove(root, [], 'e1g1')!;
    expect(nodeAt(root, p)).toMatchObject({ san: 'O-O', uci: 'e1g1' });
    expect(addMove(root, [], 'e1h1')).toEqual(p);
  });
  it('promotes and deletes', () => {
    const root = createTree();
    const main = addLine(root, [], ['e2e4', 'e7e5']);
    const alt = addLine(root, main.slice(0, 1), ['c7c5', 'g1f3']);
    promoteToMainline(root, alt);
    expect(mainlinePath(root)).toEqual(alt);
    promoteVariation(root, main);
    expect(mainlinePath(root)).toEqual(main);
    expect(deleteAt(root, alt.slice(0, 2))).toEqual(alt.slice(0, 1));
    expect(nodeAt(root, main.slice(0, 1))!.children).toHaveLength(1);
  });
  it('edits a fork without touching the original', () => {
    const root = createTree();
    const main = addLine(root, [], ['e2e4', 'e7e5', 'g1f3']);
    const alt = addLine(root, main.slice(0, 1), ['c7c5']);
    const before = JSON.stringify(root);
    const a = forkPath(root, main);
    addLine(a, main, ['b8c6']);
    nodeAt(a, main)!.comment = 'x';
    const b = forkPath(root, alt);
    promoteToMainline(b, alt);
    deleteAt(b, alt);
    expect(JSON.stringify(root)).toBe(before);
    expect(nodeAt(a, main)).toMatchObject({ comment: 'x', children: [{ san: 'Nc6' }] });
  });
  it('keeps the place and the start position\'s drawings through PGN', () => {
    const root = createTree();
    const main = addLine(root, [], ['e2e4', 'e7e5']);
    const alt = addLine(root, main.slice(0, 1), ['c7c5', 'g1f3']);
    root.shapes = [{ orig: 'e2', dest: 'e4', color: 'green' }];
    const back = pgnToTree(treeToPgn(root))!.root;
    expect(back.shapes).toEqual(root.shapes);
    expect(nodeAt(back, pathFromIndexes(back, pathToIndexes(root, alt)))!.san).toBe('Nf3');
  });
  it('round-trips PGN with variations, comments, NAGs and shapes', () => {
    const root = createTree();
    const p = addLine(root, [], ['e2e4', 'e7e5', 'g1f3']);
    addLine(root, p.slice(0, 1), ['c7c5']);
    const n = nodeAt(root, p)!;
    n.comment = 'Developing';
    n.nags = [1];
    n.shapes = [{ orig: 'f3', dest: 'e5', color: 'red' }, { orig: 'd4', color: 'green' }];
    const pgn = treeToPgn(root, { White: 'A' });
    expect(pgn).toContain('( 1... c5 )');
    expect(pgn).toContain('$1');
    expect(pgn).toContain('[%cal Rf3e5]');
    expect(pgn).toContain('[%csl Gd4]');
    const back = pgnToTree(pgn)!;
    const bp = mainlinePath(back.root);
    expect(bp.map((id) => nodeAt(back.root, bp.slice(0, bp.indexOf(id) + 1))!.san)).toEqual(['e4', 'e5', 'Nf3']);
    const bn = nodeAt(back.root, bp)!;
    expect(bn.comment).toBe('Developing');
    expect(bn.nags).toEqual([1]);
    expect(bn.shapes).toHaveLength(2);
    expect(bn.shapes).toEqual(
      expect.arrayContaining([
        { orig: 'f3', dest: 'e5', color: 'red' },
        { orig: 'd4', dest: undefined, color: 'green' },
      ]),
    );
    expect(nodeAt(back.root, bp.slice(0, 1))!.children.map((c) => c.san)).toEqual(['e5', 'c5']);
    expect(back.headers.White).toBe('A');
  });
  it('keeps custom start positions', () => {
    const fen = '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1';
    const root = createTree(fen);
    addMove(root, [], 'e2e4');
    const back = pgnToTree(treeToPgn(root))!;
    expect(back.root.fen).toBe(fen);
  });
  it('null move flips the side to move unless in check', () => {
    expect(nullMoveFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1')).toBe(
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1',
    );
    expect(nullMoveFen('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3')).toBeUndefined();
  });
  it('numbers moves from any start', () => {
    const root = createTree('8/8/4k3/8/8/4K3/4P3/8 b - - 0 40');
    const p = addLine(root, [], ['e6d6', 'e3d3']);
    expect(p).toHaveLength(2);
    expect(moveNumberOf(nodeAt(root, p.slice(0, 1))!, root.fen)).toEqual({ n: 40, white: false });
    expect(moveNumberOf(nodeAt(root, p)!, root.fen)).toEqual({ n: 41, white: true });
  });
});

describe('bookmarks and evaluations in PGN', () => {
  it('keeps a bookmark beside other marks through a save, and names it by the note', () => {
    const { root } = pgnToTree('1. e4 $1 $220 {Best by test. More later} e5 (1... c5 $220) *')!;
    const back = pgnToTree(treeToPgn(root))!.root;
    expect(bookmarks(back).map((b) => [b.node.san, b.title, b.node.nags])).toEqual([
      ['e4', 'Best by test', [1, 220]],
      ['c5', undefined, [220]],
    ]);
  });
  it('keeps evaluations that came with a PGN, and adds known ones only when asked', () => {
    const { root } = pgnToTree('1. e4 {[%eval 0.33,20] King pawn} e5 {[%eval #-3]} 2. Nf3 *')!;
    expect(root.children[0]).toMatchObject({ comment: 'King pawn', eval: { cp: 33, depth: 20 } });
    const plain = treeToPgn(root);
    expect(plain).toContain('[%eval 0.33,20]');
    expect(plain.match(/%eval/g)).toHaveLength(2);
    const out = treeToPgn(root, {}, (fen) => (fen.includes('5N2') ? { cp: -120 } : undefined));
    expect(pgnToTree(out)!.root.children[0]!.children[0]).toMatchObject({ eval: { mate: -3 } });
    expect(out).toContain('[%eval -1.20]');
  });
});
