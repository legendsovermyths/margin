import { useMemo } from 'react';
import { bookmarks, moveNumberOf } from '@margin/core/analysis/tree';
import { useBoard } from './store';

/** The marked moves, by the start of their note or by the move itself. Nothing until there is one. */
export function Bookmarks() {
  const root = useBoard((s) => s.root);
  const current = useBoard((s) => s.path).join('/');
  const goto = useBoard((s) => s.goto);
  const list = useMemo(() => bookmarks(root), [root]);
  if (!list.length) return null;
  return (
    <nav className="bm" aria-label="Bookmarks">
      {list.map((b) => {
        const { n, white } = moveNumberOf(b.node, root.fen);
        const move = `${n}${white ? '.' : '…'} ${b.node.san}`;
        const key = b.path.join('/');
        return (
          <button key={key} aria-current={key === current} title={b.title ? move : undefined} onClick={() => goto(b.path)}>
            {b.title ?? <span className="mono">{move}</span>}
          </button>
        );
      })}
    </nav>
  );
}
