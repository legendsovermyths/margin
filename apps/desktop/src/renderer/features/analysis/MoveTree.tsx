import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NAGS, isBookmarked, moveNumberOf, nodeAt, type Path, type TreeNode } from '@margin/core/analysis/tree';
import { foldedText, isFolded, toggleFold, useFolds, variationOf } from '@margin/app/analysis/tools';
import { IconBookmark, IconNext } from '../../design/icons';
import { useBoard, useView } from './store';

const NAG_SYMBOL = new Map(NAGS.map((n) => [n.nag, n.symbol]));

interface Menu {
  x: number;
  y: number;
  path: Path;
}

/**
 * The move tree as a scoresheet: the main line in numbered rows, variations as
 * indented inline text under the move they replace, comments in place.
 */
export function MoveTree() {
  const root = useBoard((s) => s.root);
  const path = useBoard((s) => s.path);
  useBoard((s) => s.version);
  const goto = useBoard((s) => s.goto);
  const showComments = useView((s) => s.comments);
  const showBookmarks = useView((s) => s.bookmarks);
  const foldLines = useView((s) => s.foldLines);
  const byHand = useFolds((s) => s.byHand);
  const [menu, setMenu] = useState<Menu>();
  const ref = useRef<HTMLDivElement>(null);
  const current = path.join('/');

  useEffect(() => {
    ref.current?.querySelector('.tm.is-current')?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(undefined);
    window.addEventListener('click', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', close);
    };
  }, [menu]);

  const token = (n: TreeNode, p: Path, withNumber: boolean) => {
    const key = p.join('/');
    const { n: num, white } = moveNumberOf(n, root.fen);
    const nags = (n.nags ?? []).map((x) => NAG_SYMBOL.get(x)).filter(Boolean).join('');
    return (
      <button
        key={key}
        className={`tm ${key === current ? 'is-current' : ''}`}
        onClick={() => goto(p)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY, path: p });
        }}
      >
        {withNumber && <span className="tm-num">{white ? `${num}.` : `${num}…`}</span>}
        {n.san}
        {nags && <span className="tm-nag">{nags}</span>}
        {showBookmarks && isBookmarked(n) && (
          <span className="tm-mark" title="Bookmarked">
            <IconBookmark filled />
          </span>
        )}
      </button>
    );
  };

  const comment = (n: TreeNode, key: string) =>
    showComments && n.comment ? (
      <span key={`c-${key}`} className="tm-comment">
        {n.comment}
      </span>
    ) : null;

  // Inline rendering for variations: "12… Nf6 13. e5 (13. d4 d5) Ne4".
  const inline = (start: TreeNode, parentPath: Path, out: ReactNode[]) => {
    let p = [...parentPath, start.id];
    out.push(token(start, p, true));
    let c = comment(start, p.join('/'));
    if (c) out.push(c);
    if (start.children.length && isFolded(p, path, byHand, foldLines)) {
      const at = p;
      out.push(
        <button key={`f-${at.join('/')}`} className="tm-more" onClick={() => toggleFold(at, false)}>
          … {foldedText(start)}
        </button>,
      );
      return;
    }
    let force = !!c;
    let node = start;
    while (node.children[0]) {
      const next: TreeNode = node.children[0];
      const np = [...p, next.id];
      out.push(token(next, np, force || moveNumberOf(next, root.fen).white));
      c = comment(next, np.join('/'));
      if (c) out.push(c);
      force = !!c;
      for (const alt of node.children.slice(1)) {
        const nested: ReactNode[] = [];
        inline(alt, p, nested);
        out.push(
          <span key={`v-${p.join('/')}-${alt.id}`} className="tm-paren">
            ({nested})
          </span>,
        );
        force = true;
      }
      node = next;
      p = np;
    }
  };

  // Main line rows.
  const rows: ReactNode[] = [];
  let n: TreeNode = root;
  let p: Path = [];
  let row: { num: number; w?: ReactNode; b?: ReactNode } | null = null;
  const flush = (key: string) => {
    if (!row) return;
    rows.push(
      <div key={`r-${key}`} className="tr">
        <span className="tr-num">{row.num}</span>
        <span className="tr-cell">{row.w ?? <span className="tr-gap">…</span>}</span>
        <span className="tr-cell">{row.b}</span>
      </div>,
    );
    row = null;
  };
  if (showComments && root.comment) rows.push(<p key="rc" className="tm-comment tm-block">{root.comment}</p>);
  while (n.children[0]) {
    const c: TreeNode = n.children[0];
    const cp = [...p, c.id];
    const { n: num, white } = moveNumberOf(c, root.fen);
    if (white || !row) {
      flush(cp.join('/'));
      row = { num };
    }
    if (white) row!.w = token(c, cp, false);
    else row!.b = token(c, cp, false);
    const alts = n.children.slice(1);
    const cmt = showComments && c.comment;
    if (alts.length || cmt) {
      flush(cp.join('/'));
      if (cmt) rows.push(<p key={`cm-${cp.join('/')}`} className="tm-comment tm-block">{c.comment}</p>);
      for (const alt of alts) {
        const out: ReactNode[] = [];
        inline(alt, p, out);
        const at = [...p, alt.id];
        const folded = isFolded(at, path, byHand, foldLines);
        rows.push(
          <div key={`var-${p.join('/')}-${alt.id}`} className="tree-var">
            {alt.children.length > 0 && (
              <button className="tm-fold" aria-expanded={!folded} aria-label={folded ? 'Open variation' : 'Fold variation'} title={folded ? 'Open variation' : 'Fold variation'} onClick={() => toggleFold(at, !folded)}>
                <IconNext />
              </button>
            )}
            {out}
          </div>,
        );
      }
    }
    n = c;
    p = cp;
  }
  flush('end');

  const promote = useBoard((s) => s.promote);
  const remove = useBoard((s) => s.remove);
  const toggleBookmark = useBoard((s) => s.toggleBookmark);
  const menuNode = menu && nodeAt(root, menu.path);
  const variation = menu && variationOf(root, menu.path);
  const variationFolded = variation && isFolded(variation, path, byHand, foldLines);

  return (
    <div className="tree" ref={ref}>
      {rows.length ? rows : <p className="t-3 tree-empty">Make a move on the board, or load a position.</p>}
      {menu && (
        <div className="tree-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => (toggleBookmark(menu.path), setMenu(undefined))}>{menuNode && isBookmarked(menuNode) ? 'Remove bookmark' : 'Bookmark'}</button>
          {variation && <button onClick={() => (toggleFold(variation, !variationFolded), setMenu(undefined))}>{variationFolded ? 'Open variation' : 'Fold variation'}</button>}
          <button onClick={() => (promote(menu.path, true), setMenu(undefined))}>Make main line</button>
          <button onClick={() => (promote(menu.path, false), setMenu(undefined))}>Move variation up</button>
          <button onClick={() => (remove(menu.path), setMenu(undefined))}>Delete from here</button>
        </div>
      )}
    </div>
  );
}
