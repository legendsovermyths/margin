import { useEffect, useMemo, useRef } from 'react';
import { lineMoves } from '@margin/core/analysis/variation';
import type { Path } from '@margin/core/analysis/tree';
import { usePreview, type PreviewLine } from './store';

/** Pointer rest before a move shows on the board, so crossing the list doesn't flicker. */
const HOVER_MS = 90;

/**
 * A line of moves to look at: point at one to see its position on the board,
 * click to stay there. `prefix` are preview moves already on the board before it.
 */
export function LineMoves({ fen, pv, base, prefix = [], max = 14 }: { fen: string; pv: readonly string[]; base: Path; prefix?: readonly string[]; max?: number }) {
  const moves = useMemo(() => lineMoves(fen, pv.slice(0, max)), [fen, pv, max]);
  const pin = usePreview((s) => s.pin);
  const setHover = usePreview((s) => s.setHover);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The engine may replace the line under the pointer; a click takes what is on the board.
  const shown = useRef<PreviewLine>(undefined);
  const over = useRef(-1);

  const lineTo = (i: number): PreviewLine => ({ base, ucis: [...prefix, ...moves.map((m) => m.uci)], at: prefix.length + i + 1 });
  const leave = () => {
    clearTimeout(timer.current);
    over.current = -1;
    shown.current = undefined;
    setHover(undefined);
  };
  // The line can go away under the pointer (another tab, another position), and no leave event follows.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (shown.current && usePreview.getState().hover === shown.current) setHover(undefined);
    },
    [setHover],
  );

  return (
    <span className="lm mono" onMouseLeave={leave}>
      {moves.map((m, i) => {
        const [, turn, , , , full] = m.fenBefore.split(' ');
        const number = turn === 'w' ? `${full}.` : i === 0 ? `${full}…` : '';
        return (
          <button
            key={i}
            className="lm-move"
            tabIndex={i === 0 ? 0 : -1}
            onMouseMove={(e) => {
              // Only a pointer that moved is pointing: a line appearing under a resting one is not.
              if (over.current === i || (!e.movementX && !e.movementY)) return;
              over.current = i;
              clearTimeout(timer.current);
              shown.current = undefined;
              timer.current = setTimeout(() => {
                shown.current = lineTo(i);
                setHover(shown.current);
              }, HOVER_MS);
            }}
            onClick={() => {
              clearTimeout(timer.current);
              pin(shown.current ?? lineTo(i));
              shown.current = undefined;
            }}
          >
            {number && <span className="lm-num">{number}</span>}
            {m.san}
          </button>
        );
      })}
    </span>
  );
}
