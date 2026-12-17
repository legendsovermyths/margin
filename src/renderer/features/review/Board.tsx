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
  movable?: { color: 'white' | 'black'; dests: Map<Key, Key[]>; onMove(orig: Key, dest: Key): void };
}

export function Board({ fen, orientation, lastMove, check, shapes, movable }: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const onMove = useRef(movable?.onMove);
  onMove.current = movable?.onMove;

  const initial = useRef({ fen, orientation });

  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, {
      fen: initial.current.fen,
      orientation: initial.current.orientation,
      coordinates: true,
      animation: { enabled: true, duration: 240 },
      highlight: { lastMove: true, check: true },
      draggable: { showGhost: true },
      drawable: {
        enabled: false,
        visible: true,
        brushes: { best: { key: 'best', color: BEST_ARROW.color, opacity: BEST_ARROW.opacity, lineWidth: 10 } } as never,
      },
      premovable: { enabled: false },
      events: { move: (o, d) => onMove.current?.(o, d) },
    });
    return () => {
      api.current?.destroy();
      api.current = null;
    };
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

  return <div className="board cg-wrap-host" ref={el} />;
}
