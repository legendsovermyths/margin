/// <reference types="vitest/globals" />
import { computeAnimPlan } from '../anim';
import { parsePlacement } from '../fen';
import { keyToSquare as k, pointToSquare, squareCenter, squareOrigin, squareToKey } from '../geometry';
import {
  MODE_DRAG,
  MODE_DRAW,
  MODE_PRESS_PIECE,
  initialUi,
  longPress,
  touchDown,
  touchMove,
  touchUp,
  type Ctx,
  type Ui,
} from '../interaction';
import { arrowDestCounts, shapeGeometry, toggleShape } from '../shapes';
import type { Shape } from '../types';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('square mapping', () => {
  it('round-trips keys', () => {
    expect(k('a1')).toBe(0);
    expect(k('h8')).toBe(63);
    expect(k('e4')).toBe(28);
    expect(k('i1')).toBe(-1);
    for (let sq = 0; sq < 64; sq++) expect(k(squareToKey(sq))).toBe(sq);
  });

  it('puts a1 bottom-left for white and top-right for black', () => {
    expect(squareOrigin(k('a1'), true, 10)).toEqual({ x: 0, y: 70 });
    expect(squareOrigin(k('h8'), true, 10)).toEqual({ x: 70, y: 0 });
    expect(squareOrigin(k('a1'), false, 10)).toEqual({ x: 70, y: 0 });
    expect(squareOrigin(k('h8'), false, 10)).toEqual({ x: 0, y: 70 });
    expect(squareCenter(k('e4'), true, 10)).toEqual({ x: 45, y: 45 });
  });

  it('hit-tests points in both orientations', () => {
    expect(pointToSquare(1, 79, true, 80)).toBe(k('a1'));
    expect(pointToSquare(79, 1, true, 80)).toBe(k('h8'));
    expect(pointToSquare(1, 79, false, 80)).toBe(k('h8'));
    expect(pointToSquare(79, 1, false, 80)).toBe(k('a1'));
    expect(pointToSquare(45, 45, true, 80)).toBe(k('e4'));
    expect(pointToSquare(45, 45, false, 80)).toBe(k('d5'));
    for (let sq = 0; sq < 64; sq++) {
      for (const white of [true, false]) {
        const c = squareCenter(sq, white, 10);
        expect(pointToSquare(c.x, c.y, white, 80)).toBe(sq);
      }
    }
  });

  it('returns -1 outside the board', () => {
    expect(pointToSquare(-1, 10, true, 80)).toBe(-1);
    expect(pointToSquare(10, 80, true, 80)).toBe(-1);
    expect(pointToSquare(80, 10, true, 80)).toBe(-1);
  });
});

describe('animation plan', () => {
  const plan = (a: string, b: string) => computeAnimPlan(parsePlacement(a), parsePlacement(b));

  it('slides a moved piece', () => {
    const p = plan(START, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
    expect(p.moves).toEqual([{ from: k('e2'), to: k('e4'), code: 'wP' }]);
    expect(p.fades).toEqual([]);
  });

  it('fades a captured piece', () => {
    const p = plan('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', '4k3/8/8/3P4/8/8/8/4K3 b - - 0 1');
    expect(p.moves).toEqual([{ from: k('e4'), to: k('d5'), code: 'wP' }]);
    expect(p.fades).toEqual([{ sq: k('d5'), code: 'bP' }]);
  });

  it('moves king and rook when castling', () => {
    const p = plan('4k3/8/8/8/8/8/8/4K2R w K - 0 1', '4k3/8/8/8/8/8/8/5RK1 b - - 0 1');
    expect(p.moves).toEqual(
      expect.arrayContaining([
        { from: k('e1'), to: k('g1'), code: 'wK' },
        { from: k('h1'), to: k('f1'), code: 'wR' },
      ]),
    );
    expect(p.moves).toHaveLength(2);
    expect(p.fades).toEqual([]);
  });

  it('fades the pawn taken en passant', () => {
    const p = plan('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', '4k3/8/3P4/8/8/8/8/4K3 b - - 0 2');
    expect(p.moves).toEqual([{ from: k('e5'), to: k('d6'), code: 'wP' }]);
    expect(p.fades).toEqual([{ sq: k('d5'), code: 'bP' }]);
  });

  it('fades the promoting pawn and shows the new piece in place', () => {
    const p = plan('1n2k3/2P5/8/8/8/8/8/4K3 w - - 0 1', '1Q2k3/8/8/8/8/8/8/4K3 b - - 0 1');
    expect(p.moves).toEqual([]);
    expect(p.fades).toEqual(expect.arrayContaining([{ sq: k('c7'), code: 'wP' }, { sq: k('b8'), code: 'bN' }]));
  });

  it('matches each piece to the nearest one of its kind', () => {
    // Knights on b1 and g1; the g1 knight goes to f3.
    const p = plan('4k3/8/8/8/8/8/8/1N2K1N1 w - - 0 1', '4k3/8/8/8/8/5N2/8/1N2K3 b - - 0 1');
    expect(p.moves).toEqual([{ from: k('g1'), to: k('f3'), code: 'wN' }]);
  });

  it('plans nothing for an unchanged position', () => {
    expect(plan(START, START)).toEqual({ moves: [], fades: [] });
  });
});

describe('shapes', () => {
  const arrow: Shape = { orig: 'e2', dest: 'e4', brush: 'green' };

  it('adds, removes and recolours like chessground', () => {
    const one = toggleShape([], arrow);
    expect(one).toEqual([arrow]);
    expect(toggleShape(one, arrow)).toEqual([]);
    expect(toggleShape(one, { ...arrow, brush: 'red' })).toEqual([{ ...arrow, brush: 'red' }]);
    const circle: Shape = { orig: 'e2', brush: 'green' };
    expect(toggleShape(one, circle)).toEqual([arrow, circle]);
  });

  it('counts arrows sharing a destination', () => {
    const counts = arrowDestCounts([arrow, { orig: 'd2', dest: 'e4', brush: 'red' }, { orig: 'e4', brush: 'blue' }]);
    expect(counts.get('e4')).toBe(2);
  });

  it('points arrows from the origin centre to short of the target centre', () => {
    const s = 64;
    const g = shapeGeometry(k('e2'), k('e4'), true, s, 10, false, false, false);
    if (g.kind !== 'arrow') throw new Error('expected an arrow');
    const from = squareCenter(k('e2'), true, s);
    const to = squareCenter(k('e4'), true, s);
    expect(g.line.slice(0, 2)).toEqual([from.x, from.y]);
    expect(g.line[2]).toBeCloseTo(to.x);
    expect(g.line[3]).toBeCloseTo(to.y + 10); // 10/64 of a square short
    expect(g.head[1]).toBeLessThan(g.line[3]); // tip points up the board, toward e4
    expect(g.width).toBeCloseTo(10);
  });

  it('reverses with the board', () => {
    const g = shapeGeometry(k('e2'), k('e4'), false, 64, 10, false, false, false);
    if (g.kind !== 'arrow') throw new Error('expected an arrow');
    expect(g.head[1]).toBeGreaterThan(g.line[1]); // flipped: e4 is below e2
  });

  it('draws circles as rings inside the square', () => {
    const g = shapeGeometry(k('e4'), -1, true, 64, 10, false, false, false);
    expect(g).toEqual({ kind: 'circle', cx: 288, cy: 288, r: 30, width: 4 });
  });

  it('bends knight arrows along the long leg first', () => {
    const g = shapeGeometry(k('g1'), k('f3'), true, 64, 10, false, false, true);
    if (g.kind !== 'arrow') throw new Error('expected an arrow');
    const a = squareCenter(k('g1'), true, 64);
    const b = squareCenter(k('f3'), true, 64);
    expect(g.line.slice(2, 4)).toEqual([a.x, b.y]); // corner on the g-file at rank 3
  });
});

describe('touch state machine', () => {
  const S = 10; // square size; board is 80
  const at = (key: string, white = true) => squareCenter(k(key), white, S);
  const ctx = (over: Partial<Ctx> = {}): Ctx => {
    const dests: number[][] = Array.from({ length: 64 }, () => []);
    dests[k('e2')] = [k('e3'), k('e4')];
    dests[k('g1')] = [k('f3'), k('h3')];
    return {
      placement: parsePlacement(START),
      white: true,
      size: 80,
      movable: 1,
      dests,
      drawing: true,
      pencil: false,
      pencilBrush: 'red',
      gen: 1,
      renderId: 1,
      uncontrolled: true,
      ...over,
    };
  };
  const down = (ui: Ui, c: Ctx, key: string) => touchDown(ui, c, at(key, c.white).x, at(key, c.white).y);
  const move = (ui: Ui, c: Ctx, key: string) => touchMove(ui, c, at(key, c.white).x, at(key, c.white).y);

  it('moves by tap-tap', () => {
    const c = ctx();
    let ui = down(initialUi(), c, 'e2');
    expect(ui.mode).toBe(MODE_PRESS_PIECE);
    let r = touchUp(ui, c);
    expect(r.ui.selected).toBe(k('e2'));
    ui = down(r.ui, c, 'e4');
    r = touchUp(ui, c);
    expect(r.effect).toEqual({ kind: 'move', from: k('e2'), to: k('e4'), dragged: false });
    expect(r.ui.selected).toBe(-1);
  });

  it('deselects on a second tap of the same piece or on a non-destination', () => {
    const c = ctx();
    const sel = touchUp(down(initialUi(), c, 'e2'), c).ui;
    expect(touchUp(down(sel, c, 'e2'), c).ui.selected).toBe(-1);
    const r = touchUp(down(sel, c, 'e5'), c);
    expect(r.ui.selected).toBe(-1);
    expect(r.effect).toEqual({ kind: 'none' });
  });

  it('switches selection to another own piece', () => {
    const c = ctx();
    const sel = touchUp(down(initialUi(), c, 'e2'), c).ui;
    expect(touchUp(down(sel, c, 'g1'), c).ui.selected).toBe(k('g1'));
  });

  it('drags to a legal square and reports a dragged move', () => {
    const c = ctx();
    let ui = down(initialUi(), c, 'g1');
    ui = move(ui, c, 'f3');
    expect(ui.mode).toBe(MODE_DRAG);
    expect(ui.hover).toBe(k('f3'));
    const r = touchUp(ui, c);
    expect(r.effect).toEqual({ kind: 'move', from: k('g1'), to: k('f3'), dragged: true });
    expect([r.ui.dropFrom, r.ui.dropTo, r.ui.dropRender]).toEqual([k('g1'), k('f3'), 1]);
  });

  it('snaps an illegal drop back', () => {
    const c = ctx();
    const ui = move(down(initialUi(), c, 'g1'), c, 'g3');
    const r = touchUp(ui, c);
    expect(r.effect).toEqual({ kind: 'none' });
    expect(r.ui.selected).toBe(-1);
    expect(r.ui.dropFrom).toBe(-1);
  });

  it("doesn't pick up the opponent's pieces", () => {
    const c = ctx();
    const ui = move(down(initialUi(), c, 'e7'), c, 'e5');
    expect(ui.mode).not.toBe(MODE_DRAG);
  });

  it('draws with the pencil: tap for a circle, drag for an arrow', () => {
    const c = ctx({ pencil: true });
    let ui = down(initialUi(), c, 'e2');
    expect(ui.mode).toBe(MODE_DRAW);
    expect(touchUp(ui, c).effect).toEqual({ kind: 'shape', orig: k('e2'), dest: -1, brush: 'red' });
    ui = move(down(initialUi(), c, 'e2'), c, 'e4');
    expect(touchUp(ui, c).effect).toEqual({ kind: 'shape', orig: k('e2'), dest: k('e4'), brush: 'red' });
  });

  it('turns a long press into a green drawing and keeps the old selection', () => {
    const c = ctx();
    const sel = touchUp(down(initialUi(), c, 'g1'), c).ui;
    let ui = down(sel, c, 'e2');
    expect(longPress(ui, c, ui.touch - 1)).toBeNull(); // stale timer
    ui = longPress(ui, c, ui.touch)!;
    expect(ui.mode).toBe(MODE_DRAW);
    expect(ui.drawBrush).toBe('green');
    expect(ui.selected).toBe(k('g1'));
    ui = move(ui, c, 'e4');
    expect(touchUp(ui, c).effect).toEqual({ kind: 'shape', orig: k('e2'), dest: k('e4'), brush: 'green' });
  });

  it('ignores a long press after the finger moved, or with drawing off', () => {
    const c = ctx();
    const ui = move(down(initialUi(), c, 'e2'), c, 'e4');
    expect(longPress(ui, c, ui.touch)).toBeNull();
    const off = ctx({ drawing: false });
    const ui2 = down(initialUi(), off, 'e2');
    expect(longPress(ui2, off, ui2.touch)).toBeNull();
  });

  it('clears own drawings on a tap on an empty square, only when uncontrolled', () => {
    expect(touchUp(down(initialUi(), ctx(), 'e5'), ctx()).effect).toEqual({ kind: 'clear' });
    const c = ctx({ uncontrolled: false });
    expect(touchUp(down(initialUi(), c, 'e5'), c).effect).toEqual({ kind: 'none' });
  });

  it('forgets the selection when the position changes', () => {
    const c = ctx();
    const sel = touchUp(down(initialUi(), c, 'e2'), c).ui;
    const next = ctx({ gen: 2, uncontrolled: false });
    expect(touchUp(down(sel, next, 'e4'), next).effect).toEqual({ kind: 'none' });
  });

  it('hit-tests through a flipped board', () => {
    const c = ctx({ white: false });
    const ui = move(down(initialUi(), c, 'g1'), c, 'f3');
    expect(touchUp(ui, c).effect).toEqual({ kind: 'move', from: k('g1'), to: k('f3'), dragged: true });
  });
});
