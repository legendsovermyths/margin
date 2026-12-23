import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, View } from 'react-native';
import { Canvas, Group, Picture, createPicture, useFont } from '@shopify/react-native-skia';
import { GestureDetector, GestureStateManager, useManualGesture } from 'react-native-gesture-handler';
import { Easing, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { runOnUI, scheduleOnRN } from 'react-native-worklets';
import * as Haptics from 'expo-haptics';
import { computeAnimPlan, type AnimPlan } from './anim';
import { BRUSHES } from './brushes';
import { drawBoard, drawPiece, drawShape, drawUnderlay, GHOST_OPACITY, type DrawableShape } from './draw';
import { findKing, parsePlacement, turnOf, type Placement } from './fen';
import { keyToSquare, squareOrigin, squareToKey } from './geometry';
import {
  MODE_DRAG,
  MODE_DRAW,
  MODE_PRESS_OTHER,
  MODE_PRESS_PIECE,
  initialUi,
  longPress,
  touchCancel,
  touchDown,
  touchMove,
  touchUp,
  LONG_PRESS_MS,
  type Ctx,
  type Ui,
} from './interaction';
import { getPieceSheet, pieceIndex, sheetCellPx } from './pieceSheet';
import { arrowDestCounts, toggleShape } from './shapes';
import type { BoardProps, Brush, Shape } from './types';

/** The dragged piece is drawn this much larger, centred this many squares above the finger. */
const LIFT_SCALE = 1.35;
const LIFT_OFFSET = 0.9;
const NO_SHAPES: Shape[] = [];

interface Position {
  placement: Placement;
  /** Increments whenever the placement changes. */
  gen: number;
  plan: AnimPlan;
  /** Per square of the new placement: the square its piece slides from, or -1. */
  slideFrom: number[];
  /** Sheet index per square, -1 if empty. */
  index: number[];
  /** Captured or promoted pieces fading out: square and sheet index. */
  fades: { sq: number; idx: number }[];
}

function resolve(shapes: Shape[], knightL: boolean, counts: Map<string, number>): DrawableShape[] {
  const out: DrawableShape[] = [];
  for (const s of shapes) {
    const orig = keyToSquare(s.orig);
    if (orig < 0) continue;
    const dest = s.dest && s.dest !== s.orig ? keyToSquare(s.dest) : -1;
    const b = BRUSHES[s.brush] ?? BRUSHES.green;
    out.push({ orig, dest, color: b.color, opacity: b.opacity, lineWidth: b.lineWidth, shorten: dest >= 0 && (counts.get(s.dest!) ?? 0) > 1, knightL });
  }
  return out;
}

export function Board({
  fen,
  orientation,
  lastMove,
  check,
  shapes,
  movable,
  userShapes,
  onUserShapes,
  onTap,
  drawing = true,
  pencil = false,
  pencilBrush = 'green',
  coordinates = true,
  theme,
  pieceSet = 'margin',
  size,
  animationDuration = 240,
}: BoardProps) {
  const white = orientation === 'white';
  const sq = size / 8;
  const renderId = useRef(0);
  renderId.current += 1;
  const rid = renderId.current;

  // Position and animation plan. The previous placement is the one last committed, so a
  // re-render without a new placement never restarts or replays an animation.
  const committed = useRef<{ placement: Placement; gen: number } | null>(null);
  const userMove = useRef<{ from: number; to: number; dragged: boolean } | null>(null);
  const placementField = fen.trim().split(/\s+/)[0] ?? '';
  const pos = useMemo<Position>(() => {
    const placement = parsePlacement(fen);
    const prev = committed.current;
    let plan: AnimPlan = prev && animationDuration > 0 ? computeAnimPlan(prev.placement, placement) : { moves: [], fades: [] };
    const um = userMove.current;
    if (um?.dragged) {
      // A dropped piece is already where it belongs, and so is what it captured.
      plan = { moves: plan.moves.filter((m) => !(m.from === um.from && m.to === um.to)), fades: plan.fades.filter((f) => f.sq !== um.to) };
    }
    const slideFrom = new Array<number>(64).fill(-1);
    for (const m of plan.moves) slideFrom[m.to] = m.from;
    const index = placement.map((c) => (c ? pieceIndex(c) : -1));
    const fades = plan.fades.map((f) => ({ sq: f.sq, idx: pieceIndex(f.code) }));
    return { placement, gen: (prev?.gen ?? 0) + 1, plan, slideFrom, index, fades };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placementField]);

  const progress = useSharedValue(1);
  const animGen = useSharedValue(0);
  useLayoutEffect(() => {
    committed.current = { placement: pos.placement, gen: pos.gen };
    userMove.current = null;
    if (!pos.plan.moves.length && !pos.plan.fades.length) return;
    const gen = pos.gen;
    const duration = animationDuration;
    runOnUI(() => {
      'worklet';
      animGen.value = gen;
      progress.value = 0;
      progress.value = withTiming(1, { duration, easing: Easing.bezier(0.22, 1, 0.36, 1) });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, animGen, progress]);

  const dests = useMemo(() => {
    const out: number[][] = Array.from({ length: 64 }, () => []);
    movable?.dests.forEach((ds, from) => {
      const f = keyToSquare(from);
      if (f >= 0) out[f] = ds.map(keyToSquare).filter((d) => d >= 0);
    });
    return out;
  }, [movable?.dests]);

  // User drawings: controlled by the parent, or kept here for the current position only.
  const controlled = !!onUserShapes;
  const [own, setOwn] = useState(() => ({ fen, shapes: userShapes ?? NO_SHAPES }));
  // As on desktop, a new `userShapes` array replaces the board's own drawings (e.g. `[]` to clear them).
  const [seed, setSeed] = useState(userShapes);
  if (!controlled && userShapes !== seed) {
    setSeed(userShapes);
    setOwn({ fen, shapes: userShapes ?? NO_SHAPES });
  }
  const mine = controlled ? (userShapes ?? NO_SHAPES) : own.fen === fen ? own.shapes : NO_SHAPES;

  const latest = useRef({ mine, controlled, fen, onUserShapes, onTap, onMove: movable?.onMove });
  latest.current = { mine, controlled, fen, onUserShapes, onTap, onMove: movable?.onMove };
  const setMine = useCallback((next: Shape[]) => {
    const l = latest.current;
    if (l.controlled) l.onUserShapes?.(next);
    else setOwn({ fen: l.fen, shapes: next });
  }, []);

  // Called from the UI thread when a touch ends with something for React to do.
  const onEffect = useCallback(
    (kind: string, a: number, b: number, c: string) => {
      const l = latest.current;
      if (kind === 'move') {
        userMove.current = { from: a, to: b, dragged: c === 'drag' };
        l.onMove?.(squareToKey(a), squareToKey(b));
      } else if (kind === 'shape') {
        setMine(toggleShape(l.mine, { orig: squareToKey(a), dest: b >= 0 ? squareToKey(b) : undefined, brush: c as Brush }));
      } else if (kind === 'clear') {
        if (l.mine.length) setMine([]);
      } else if (kind === 'tap') {
        l.onTap?.(squareToKey(a));
      } else if (kind === 'haptic') {
        void Haptics.selectionAsync();
      }
    },
    [setMine],
  );

  // Gesture context, read on the UI thread.
  const ctxValue: Ctx = {
    placement: pos.placement,
    white,
    size,
    movable: !movable ? 0 : movable.color === 'both' ? 3 : movable.color === 'white' ? 1 : 2,
    dests,
    drawing,
    pencil: drawing && pencil,
    pencilBrush,
    gen: pos.gen,
    renderId: rid,
    uncontrolled: !controlled,
  };
  const ctx = useSharedValue<Ctx>(ctxValue);
  useLayoutEffect(() => {
    ctx.value = ctxValue;
  });
  const ui = useSharedValue<Ui>(initialUi());
  const primary = useSharedValue(-1);

  const gesture = useManualGesture({
    onTouchesDown: (e) => {
      'worklet';
      if (primary.value !== -1) return;
      const t = e.changedTouches[0];
      if (!t) return;
      GestureStateManager.activate(e.handlerTag);
      primary.value = t.id;
      const next = touchDown(ui.value, ctx.value, t.x, t.y);
      ui.value = next;
      const touch = next.touch;
      setTimeout(() => {
        const lp = longPress(ui.value, ctx.value, touch);
        if (lp) {
          ui.value = lp;
          scheduleOnRN(onEffect, 'haptic', 0, 0, '');
        }
      }, LONG_PRESS_MS);
    },
    onTouchesMove: (e) => {
      'worklet';
      for (const t of e.allTouches) {
        if (t.id === primary.value) {
          ui.value = touchMove(ui.value, ctx.value, t.x, t.y);
          return;
        }
      }
    },
    onTouchesUp: (e) => {
      'worklet';
      for (const t of e.changedTouches) {
        if (t.id !== primary.value) continue;
        primary.value = -1;
        const moved = touchMove(ui.value, ctx.value, t.x, t.y);
        const r = touchUp(moved, ctx.value);
        ui.value = r.ui;
        const ef = r.effect;
        if (ef.kind === 'move') scheduleOnRN(onEffect, 'move', ef.from, ef.to, ef.dragged ? 'drag' : 'tap');
        else if (ef.kind === 'shape') scheduleOnRN(onEffect, 'shape', ef.orig, ef.dest, ef.brush);
        else if (ef.kind === 'clear') scheduleOnRN(onEffect, 'clear', 0, 0, '');
        if (ef.kind !== 'move' && (moved.mode === MODE_PRESS_PIECE || moved.mode === MODE_PRESS_OTHER)) scheduleOnRN(onEffect, 'tap', moved.downSq, 0, '');
        GestureStateManager.deactivate(e.handlerTag);
        return;
      }
    },
    onTouchesCancel: () => {
      'worklet';
      if (primary.value === -1) return;
      primary.value = -1;
      ui.value = touchCancel(ui.value, ctx.value);
    },
    onFinalize: () => {
      'worklet';
      if (primary.value === -1) return;
      primary.value = -1;
      ui.value = touchCancel(ui.value, ctx.value);
    },
  });

  // Static layers, recorded on the JS thread when their props change.
  const fontSize = Math.round(Math.max(8, Math.min(13, sq * 0.2)));
  const font = useFont(require('@expo-google-fonts/ibm-plex-mono/500Medium/IBMPlexMono_500Medium.ttf'), fontSize);
  const lastFrom = lastMove ? keyToSquare(lastMove[0]) : -1;
  const lastTo = lastMove ? keyToSquare(lastMove[1]) : -1;
  const checkSq = check ? findKing(pos.placement, turnOf(fen)) : -1;
  const boardPicture = useMemo(
    () =>
      createPicture(
        (c) => drawBoard(c, size, white, theme, [lastFrom, lastTo].filter((s) => s >= 0), checkSq, font, coordinates),
        { width: size, height: size },
      ),
    [size, white, theme, lastFrom, lastTo, checkSq, font, coordinates],
  );

  const autoShapes = shapes ?? NO_SHAPES;
  const shapesPicture = useMemo(() => {
    const counts = arrowDestCounts([...autoShapes, ...mine]);
    const list = [...resolve(autoShapes, true, counts), ...resolve(mine, false, counts)];
    return createPicture((c) => {
      for (const s of list) drawShape(c, s, size, white, false);
    }, { width: size, height: size });
  }, [autoShapes, mine, size, white]);

  const sheet = useMemo(() => getPieceSheet(pieceSet, sheetCellPx(sq, PixelRatio.get())), [pieceSet, sq]);
  const image = sheet.image;
  const cell = sheet.cell;

  // Dynamic layers, recorded on the UI thread whenever the gesture state or animation changes.
  const { placement, gen, plan, slideFrom, index, fades } = pos;
  const underlay = useDerivedValue(() => {
    const u = ui.value;
    const sel = u.selGen === gen ? u.selected : -1;
    return createPicture(
      (c) => drawUnderlay(c, size, white, sel, sel >= 0 ? dests[sel] : undefined, placement, u.mode === MODE_DRAG ? u.hover : -1),
      { width: size, height: size },
    );
  });

  const pieces = useDerivedValue(() => {
    const u = ui.value;
    const animating = plan.moves.length > 0 || plan.fades.length > 0;
    const t = !animating ? 1 : animGen.value === gen ? progress.value : 0;
    const dragFrom = u.mode === MODE_DRAG ? u.downSq : -1;
    const dropped = u.dropRender === rid && u.dropFrom >= 0;
    return createPicture(
      (c) => {
        if (t < 1) {
          for (const f of fades) {
            const o = squareOrigin(f.sq, white, sq);
            drawPiece(c, image, cell, f.idx, o.x, o.y, sq, 1 - t);
          }
        }
        for (let s = 0; s < 64; s++) {
          const idx = index[s];
          if (idx < 0) continue;
          if (dropped && s === u.dropTo) continue;
          let o = squareOrigin(dropped && s === u.dropFrom ? u.dropTo : s, white, sq);
          const from = slideFrom[s];
          if (from >= 0 && t < 1) {
            const a = squareOrigin(from, white, sq);
            o = { x: a.x + (o.x - a.x) * t, y: a.y + (o.y - a.y) * t };
          }
          drawPiece(c, image, cell, idx, o.x, o.y, sq, s === dragFrom ? GHOST_OPACITY : 1);
        }
      },
      { width: size, height: size },
    );
  });

  const pad = Math.ceil(sq * (LIFT_OFFSET + LIFT_SCALE / 2 - 0.5));
  const top = useDerivedValue(() => {
    const u = ui.value;
    return createPicture(
      (c) => {
        c.translate(0, pad);
        if (u.mode === MODE_DRAW && u.drawOrig >= 0) {
          const b = BRUSHES[u.drawBrush as Brush] ?? BRUSHES.green;
          drawShape(c, { orig: u.drawOrig, dest: u.drawDest, color: b.color, opacity: b.opacity, lineWidth: b.lineWidth, shorten: false, knightL: false }, size, white, true);
        }
        if (u.mode === MODE_DRAG && u.downSq >= 0) {
          const edge = sq * LIFT_SCALE;
          drawPiece(c, image, cell, index[u.downSq], u.x - edge / 2, u.y - sq * LIFT_OFFSET - edge / 2, edge, 1);
        }
      },
      { width: size, height: size + pad },
    );
  });

  // The canvas reaches `pad` above the board so a piece lifted from the top rank isn't cut off.
  return (
    <GestureDetector gesture={gesture}>
      <View collapsable={false} style={{ width: size, height: size }} accessibilityLabel="Chessboard" testID="board">
        <Canvas style={{ position: 'absolute', left: 0, top: -pad, width: size, height: size + pad }} pointerEvents="none">
          <Group transform={[{ translateY: pad }]}>
            <Picture picture={boardPicture} />
            <Picture picture={underlay} />
            <Picture picture={pieces} />
            <Picture picture={shapesPicture} />
          </Group>
          <Picture picture={top} />
        </Canvas>
      </View>
    </GestureDetector>
  );
}

