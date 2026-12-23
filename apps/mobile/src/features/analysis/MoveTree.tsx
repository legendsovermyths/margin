import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import { foldedText, isFolded, toggleFold, useFolds, variationOf } from '@margin/app/analysis/tools';
import { NAGS, isBookmarked, isMainline, moveNumberOf, nodeAt, type Path, type TreeNode } from '@margin/core/analysis/tree';
import { isError } from '@margin/core/classify/classify';
import type { MoveClass } from '@margin/core/types';
import { Fade } from '../../design/Fade';
import { Icon } from '../../design/icons';
import { showMenu, type MenuItem } from '../../design/sheet';
import { color, font, radius, space } from '../../design/tokens';
import { ClassGlyph } from '../review/ClassGlyph';
import { useBoard } from './store';
import { useView } from './view';

const NAG_SYMBOL = new Map(NAGS.map((n) => [n.nag, n.symbol]));
const NUM_W = 36;
const CELL_W = 112;

function nagText(n: TreeNode): string {
  return (n.nags ?? []).map((x) => NAG_SYMBOL.get(x)).filter(Boolean).join('');
}

/** A move's menu, as on the desktop's right-click menu: annotate or bookmark it, fold or promote its line, or delete it. */
function moveMenu(path: Path, foldLines: boolean, onAnnotate: (p: Path) => void) {
  const { root, path: current, promote, remove, toggleBookmark } = useBoard.getState();
  const n = nodeAt(root, path);
  if (!n) return;
  const parent = nodeAt(root, path.slice(0, -1));
  const { n: num, white } = moveNumberOf(n, root.fen);
  const items: MenuItem[] = [{ label: n.comment || nagText(n) ? 'Edit annotation' : 'Annotate', onPress: () => onAnnotate(path) }];
  items.push({ label: isBookmarked(n) ? 'Remove bookmark' : 'Bookmark', onPress: () => toggleBookmark(path) });
  const variation = variationOf(root, path);
  if (variation) {
    const folded = isFolded(variation, current, useFolds.getState().byHand, foldLines);
    items.push({ label: folded ? 'Open variation' : 'Fold variation', onPress: () => toggleFold(variation, !folded) });
  }
  if (!isMainline(root, path)) items.push({ label: 'Make main line', onPress: () => promote(path, true) });
  if (parent && parent.children[0]?.id !== n.id) items.push({ label: 'Move variation up', onPress: () => promote(path, false) });
  items.push({ label: 'Delete from here', onPress: () => remove(path), destructive: true });
  showMenu({ title: `${num}${white ? '.' : '…'} ${n.san}`, items });
}

/**
 * The move tree as a scoresheet: the main line in numbered rows, variations as
 * indented lines under the move they replace, notes in place, and a reviewed
 * game's mistakes marked. Tap a move to go there; press and hold for its menu.
 * It's the one thing on the Board screen that scrolls.
 */
export function MoveTree({ marks, onAnnotate }: { marks?: Record<string, MoveClass>; onAnnotate(p: Path): void }) {
  const root = useBoard((s) => s.root);
  const path = useBoard((s) => s.path);
  const version = useBoard((s) => s.version);
  const goto = useBoard((s) => s.goto);
  const { comments: showComments, bookmarks: showBookmarks, foldLines } = useView();
  const byHand = useFolds((s) => s.byHand);
  const current = path.join('/');

  const scroll = useRef<ScrollViewInstance>(null);
  const blockY = useRef(new Map<string, { y: number; h: number }>());
  const viewport = useRef({ y: 0, h: 0 });
  const target = useRef('');
  const [edges, setEdges] = useState({ top: true, end: true });
  let currentBlock = '';

  const contentH = useRef(0);
  const measureEdges = (y: number, h: number, content: number) =>
    setEdges((e) => {
      const next = { top: y <= 2, end: y + h >= content - 2 };
      return next.top === e.top && next.end === e.end ? e : next;
    });

  // Keep the current move in view, once its block has been laid out.
  const reveal = (key: string) => {
    const b = blockY.current.get(key);
    const v = viewport.current;
    if (!b || !v.h) return;
    const y = b.y < v.y ? Math.max(0, b.y - space(2)) : b.y + b.h > v.y + v.h ? b.y + b.h - v.h + space(2) : undefined;
    if (y === undefined) return;
    scroll.current?.scrollTo({ y, animated: true });
    // A programmatic scroll may not report itself; the fades follow where it lands.
    v.y = y;
    measureEdges(y, v.h, contentH.current);
  };
  const at = (key: string) => (e: LayoutChangeEvent) => {
    blockY.current.set(key, { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height });
    if (key === target.current) reveal(key);
  };
  const hold = (p: Path) => moveMenu(p, foldLines, onAnnotate);
  const mark = (n: TreeNode) => {
    const cls = marks?.[n.id];
    return cls && isError(cls) ? <ClassGlyph cls={cls} size={12} /> : null;
  };

  const bookmark = (n: TreeNode) => (showBookmarks && isBookmarked(n) ? <Icon name="bookmark" size={12} color={color.accentInk} /> : null);

  // A variation in one run of text: "10… f5 11. c3 (11. d4 exd4) Ne6".
  const inline = (start: TreeNode, parentPath: Path, out: ReactNode[], block: string) => {
    const token = (n: TreeNode, p: Path, withNumber: boolean) => {
      const key = p.join('/');
      const { n: num, white } = moveNumberOf(n, root.fen);
      const on = key === current;
      if (on) currentBlock = block;
      const nags = nagText(n);
      out.push(
        <Text key={key} onPress={() => goto(p)} onLongPress={() => hold(p)} suppressHighlighting={false}>
          {withNumber ? `${num}${white ? '.' : '…'} ` : ''}
          <Text style={on && s.vmOn}>{n.san}</Text>
          {nags ? <Text style={s.nag}>{nags}</Text> : null}
          {bookmark(n)}
        </Text>,
        ' ',
      );
    };
    const comment = (n: TreeNode, key: string) => {
      if (!showComments || !n.comment) return false;
      out.push(
        <Text key={`c-${key}`} style={s.inlineComment}>
          {n.comment}
        </Text>,
        ' ',
      );
      return true;
    };
    let p = [...parentPath, start.id];
    token(start, p, true);
    let force = comment(start, p.join('/'));
    if (start.children.length && isFolded(p, path, byHand, foldLines)) {
      const at = p;
      out.push(
        <Text key={`f-${at.join('/')}`} style={s.more} onPress={() => toggleFold(at, false)} accessibilityRole="button">
          … {foldedText(start)}
        </Text>,
      );
      return;
    }
    let node = start;
    while (node.children[0]) {
      const next: TreeNode = node.children[0];
      const np = [...p, next.id];
      token(next, np, force || moveNumberOf(next, root.fen).white);
      force = comment(next, np.join('/'));
      for (const alt of node.children.slice(1)) {
        const nested: ReactNode[] = [];
        inline(alt, p, nested, block);
        out.push(<Text key={`v-${p.join('/')}-${alt.id}`}>({nested})</Text>, ' ');
        force = true;
      }
      node = next;
      p = np;
    }
  };

  const cell = (n: TreeNode, p: Path, block: string) => {
    const key = p.join('/');
    const on = key === current;
    if (on) currentBlock = block;
    const nags = nagText(n);
    return (
      <Pressable
        key={key}
        onPress={() => goto(p)}
        onLongPress={() => hold(p)}
        style={({ pressed }) => [s.cell, on && s.cellOn, pressed && !on && s.cellPressed]}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        testID={`move-${n.ply}`}
      >
        <Text style={[s.san, on && s.sanOn]} numberOfLines={1}>
          {n.san}
          {nags ? <Text style={s.nag}>{nags}</Text> : null}
        </Text>
        {bookmark(n)}
        {mark(n)}
      </Pressable>
    );
  };

  // Main line rows.
  const rows: ReactNode[] = [];
  let n: TreeNode = root;
  let p: Path = [];
  let row: { key: string; num: number; w?: ReactNode; b?: ReactNode } | null = null;
  const flush = () => {
    if (!row) return;
    const r = row;
    rows.push(
      <View key={`r-${r.key}`} style={s.tr} onLayout={at(`r-${r.key}`)}>
        <Text style={s.trNum}>{r.num}.</Text>
        <View style={s.trCell}>{r.w ?? <Text style={s.gap}>…</Text>}</View>
        <View style={s.trCell}>{r.b}</View>
      </View>,
    );
    row = null;
  };
  if (showComments && root.comment)
    rows.push(
      <Text key="rc" style={s.blockComment}>
        {root.comment}
      </Text>,
    );
  while (n.children[0]) {
    const c: TreeNode = n.children[0];
    const cp = [...p, c.id];
    const { n: num, white } = moveNumberOf(c, root.fen);
    if (white || !row) {
      flush();
      row = { key: cp.join('/'), num };
    }
    if (white) row!.w = cell(c, cp, `r-${row!.key}`);
    else row!.b = cell(c, cp, `r-${row!.key}`);
    const alts = n.children.slice(1);
    const cmt = showComments && c.comment;
    if (alts.length || cmt) {
      flush();
      if (cmt)
        rows.push(
          <Text key={`cm-${cp.join('/')}`} style={s.blockComment}>
            {c.comment}
          </Text>,
        );
      for (const alt of alts) {
        const out: ReactNode[] = [];
        const block = `var-${p.join('/')}-${alt.id}`;
        inline(alt, p, out, block);
        rows.push(
          <View key={block} style={s.tvar} onLayout={at(block)}>
            <Text style={s.tvarText}>{out}</Text>
          </View>,
        );
      }
    }
    n = c;
    p = cp;
  }
  flush();

  target.current = currentBlock;
  useEffect(() => {
    reveal(target.current);
    // Only when the current move or the tree changes; `reveal` reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, version]);

  return (
    <View style={s.flex}>
      <ScrollView
        ref={scroll}
        style={s.flex}
        contentContainerStyle={s.body}
        onLayout={(e) => {
          viewport.current.h = e.nativeEvent.layout.height;
          measureEdges(viewport.current.y, viewport.current.h, contentH.current);
          // The graph above, coming or going, must not leave the current move out of view.
          reveal(target.current);
        }}
        onContentSizeChange={(_, h) => {
          contentH.current = h;
          measureEdges(viewport.current.y, viewport.current.h, h);
        }}
        onScroll={(e) => {
          viewport.current.y = e.nativeEvent.contentOffset.y;
          measureEdges(viewport.current.y, viewport.current.h, contentH.current);
        }}
        scrollEventThrottle={32}
        indicatorStyle="white"
        keyboardShouldPersistTaps="handled"
        testID="move-tree"
      >
        {rows.length ? rows : <Text style={s.empty}>Make a move on the board, or load a position</Text>}
      </ScrollView>
      {!edges.top && <Fade side="top" size={24} solid={0.25} />}
      {!edges.end && <Fade side="bottom" size={24} />}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  body: { paddingTop: space(2), paddingBottom: space(3), paddingHorizontal: space(5) },
  empty: { fontFamily: font.sans, fontSize: 14, color: color.text3, paddingVertical: space(2) },
  tr: { flexDirection: 'row', alignItems: 'center', height: 30 },
  trNum: { width: NUM_W, fontFamily: font.mono, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  trCell: { width: CELL_W },
  gap: { fontFamily: font.mono, fontSize: 15, color: color.text3, paddingHorizontal: 6 },
  cell: { flexDirection: 'row', alignItems: 'center', gap: space(1), height: 28, paddingHorizontal: 6, borderRadius: radius.control },
  cellOn: { backgroundColor: color.raised },
  cellPressed: { backgroundColor: color.surface },
  san: { flexShrink: 1, fontFamily: font.mono, fontSize: 15, color: color.text2 },
  sanOn: { color: color.text },
  nag: { color: color.accentInk },
  tvar: { paddingLeft: NUM_W + 6, paddingBottom: space(1) },
  tvarText: { fontFamily: font.mono, fontSize: 13, lineHeight: 22, color: color.text3 },
  vmOn: { color: color.text, backgroundColor: color.raised },
  more: { fontFamily: font.sans, color: color.text2 },
  inlineComment: { fontFamily: font.sans, fontSize: 13, color: color.text2 },
  blockComment: { paddingLeft: NUM_W + 6, paddingVertical: space(1), fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
});
