import { useEffect, useRef } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Config } from 'chessground/config';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import 'chessground/assets/chessground.base.css';
import './board.css';
import { BEST_ARROW } from '../../lib/arrows';

export interface BoardProps {
  fen: string;
  orientation: 'white' | 'black';
  lastMove?: [string, string];
  check?: boolean;
  shapes?: DrawShape[];
  /** When set, the side to move can play; legal destinations required. */
  movable?: { color: 'white' | 'black' | 'both'; dests: Map<Key, Key[]>; onMove(orig: Key, dest: Key): void };
  /**
   * Shapes the user drew, when the parent keeps them (Analysis saves them with the move).
   * Without `onUserShapes` the board keeps its own drawings and clears them when the position changes.
   */
  userShapes?: DrawShape[];
  onUserShapes?(shapes: DrawShape[]): void;
  /** A square was clicked, or a piece picked up. */
  onSelect?(square: Key): void;
  /** Right-drag arrows and right-click circles; on by default. */
  drawing?: boolean;
  coordinates?: boolean;
}

export function Board({ fen, orientation, lastMove, check, shapes, movable, userShapes, onUserShapes, onSelect, drawing = true, coordinates = true }: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const onMove = useRef(movable?.onMove);
  onMove.current = movable?.onMove;
  const onShapes = useRef(onUserShapes);
  onShapes.current = onUserShapes;
  const onSquare = useRef(onSelect);
  onSquare.current = onSelect;

  const initial = useRef({ fen, orientation, drawing, controlled: !!onUserShapes });

  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, {
      fen: initial.current.fen,
      orientation: initial.current.orientation,
      animation: { enabled: true, duration: 240 },
      highlight: { lastMove: true, check: true },
      draggable: { showGhost: true },
      coordinates,
      drawable: {
        enabled: initial.current.drawing,
        visible: true,
        // A left click clears your drawings, except where they are saved with the move.
        eraseOnClick: !initial.current.controlled,
        onChange: (s) => onShapes.current?.(s),
        brushes: {
          best: { key: 'best', color: BEST_ARROW.color, opacity: BEST_ARROW.opacity, lineWidth: 10 },
          line2: { key: 'line2', color: BEST_ARROW.color, opacity: 0.45, lineWidth: 8 },
          line3: { key: 'line3', color: BEST_ARROW.color, opacity: 0.28, lineWidth: 7 },
          threat: { key: 'threat', color: '#CA3431', opacity: 0.7, lineWidth: 9 },
          explorer: { key: 'explorer', color: '#5B8BB8', opacity: 0.55, lineWidth: 9 },
          // Your own arrows and circles: right-drag, with Shift for red, Alt for blue, both for yellow.
          green: { key: 'g', color: '#2F7D3A', opacity: 0.9, lineWidth: 10 },
          red: { key: 'r', color: '#C24A44', opacity: 0.85, lineWidth: 10 },
          blue: { key: 'b', color: '#4C82B8', opacity: 0.85, lineWidth: 10 },
          yellow: { key: 'y', color: '#D9A23D', opacity: 0.85, lineWidth: 10 },
        } as never,
      },
      premovable: { enabled: false },
      events: { move: (o, d) => onMove.current?.(o, d), select: (sq) => onSquare.current?.(sq) },
    });
    return () => {
      api.current?.destroy();
      api.current = null;
    };
    // Created once; later prop changes are applied with api.set below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const config: Config = {
      fen,
      orientation,
      lastMove: lastMove as Key[] | undefined,
      check: check ?? false,
      turnColor: fen.split(' ')[1] === 'b' ? 'black' : 'white',
      movable: movable
        ? { free: false, color: movable.color, dests: movable.dests, showDests: true }
        : { free: false, color: undefined, dests: new Map() },
    };
    api.current?.set(config);
    api.current?.setAutoShapes(shapes ?? []);
  }, [fen, orientation, lastMove, check, shapes, movable]);

  useEffect(() => {
    if (userShapes) api.current?.setShapes(userShapes);
  }, [userShapes]);

  // Drawings the board keeps itself belong to one position.
  useEffect(() => {
    if (!initial.current.controlled) api.current?.setShapes([]);
  }, [fen]);

  return <div className="board cg-wrap-host" ref={el} />;
}
