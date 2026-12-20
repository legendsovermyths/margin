import { useEffect, useRef, type ReactNode } from 'react';
import { ActionSheetIOS, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import { NAGS, moveNumberOf, type Path, type TreeNode } from '@margin/core/analysis/tree';
import { color, font, space } from '../../design/tokens';
import { useBoard } from './store';
import { useView } from './view';

const NAG_SYMBOL = new Map(NAGS.map((n) => [n.nag, n.symbol]));
const NUM_W = 36;

function nagText(n: TreeNode): string {
  return (n.nags ?? []).map((x) => NAG_SYMBOL.get(x)).filter(Boolean).join('');
}

/** Make main line, move up or delete, as on the desktop's right-click menu. */
export function moveMenu(path: Path) {
  const { promote, remove } = useBoard.getState();
  ActionSheetIOS.showActionSheetWithOptions(
    { options: ['Make main line', 'Move variation up', 'Delete from here', 'Cancel'], destructiveButtonIndex: 2, cancelButtonIndex: 3 },
    (i) => {
      if (i === 0) promote(path, true);
      else if (i === 1) promote(path, false);
      else if (i === 2) remove(path);
    },
  );
}

/**
 * The move tree as a scoresheet: the main line in numbered rows, variations as
 * indented inline text under the move they replace, notes in place. Tap a move
 * to go there; press and hold for the line's menu.
 */
export function MoveTree({ footer }: { footer?: ReactNode }) {
  const root = useBoard((s) => s.root);
  const path = useBoard((s) => s.path);
  const version = useBoard((s) => s.version);
  const goto = useBoard((s) => s.goto);
  const showComments = useView().comments;
  const current = path.join('/');

  const scroll = useRef<ScrollViewInstance>(null);
  const blockY = useRef(new Map<string, { y: number; h: number }>());
  const viewport = useRef({ y: 0, h: 0 });
  const target = useRef('');
  let currentBlock = '';

  // Keep the current move in view, once its block has been laid out.
  const reveal = (key: string) => {
    const b = blockY.current.get(key);
    const v = viewport.current;
    if (!b || !v.h) return;
    if (b.y < v.y) scroll.current?.scrollTo({ y: Math.max(0, b.y - space(2)), animated: true });
    else if (b.y + b.h > v.y + v.h) scroll.current?.scrollTo({ y: b.y + b.h - v.h + space(2), animated: true });
  };
  const at = (key: string) => (e: LayoutChangeEvent) => {
    blockY.current.set(key, { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height });
    if (key === target.current) reveal(key);
  };

  // Inline rendering for variations: "12… Nf6 13. e5 (13. d4 d5) Ne4".
  const inline = (start: TreeNode, parentPath: Path, out: ReactNode[], block: string) => {
    const token = (n: TreeNode, p: Path, withNumber: boolean) => {
      const key = p.join('/');
      const { n: num, white } = moveNumberOf(n, root.fen);
      const on = key === current;
      if (on) currentBlock = block;
      const nags = nagText(n);
      out.push(
        <Text key={key} onPress={() => goto(p)} onLongPress={() => moveMenu(p)} style={[s.vm, on && s.vmOn]} suppressHighlighting={false}>
          {withNumber ? <Text style={s.num}>{white ? `${num}.` : `${num}…`}</Text> : null}
          {withNumber ? ' ' : ''}
          {n.san}
          {nags ? <Text style={s.nag}>{nags}</Text> : null}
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
    let node = start;
    while (node.children[0]) {
      const next: TreeNode = node.children[0];
      const np = [...p, next.id];
      token(next, np, force || moveNumberOf(next, root.fen).white);
      force = comment(next, np.join('/'));
      for (const alt of node.children.slice(1)) {
        const nested: ReactNode[] = [];
        inline(alt, p, nested, block);
        out.push(
          <Text key={`v-${p.join('/')}-${alt.id}`} style={s.paren}>
            ({nested})
          </Text>,
          ' ',
        );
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
      <Pressable key={key} onPress={() => goto(p)} onLongPress={() => moveMenu(p)} style={({ pressed }) => [s.tm, on && s.tmOn, pressed && s.tmPressed]} accessibilityRole="button">
        <Text style={s.tmText} numberOfLines={1}>
          {n.san}
          {nags ? <Text style={s.nag}>{nags}</Text> : null}
        </Text>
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
        <Text style={s.trNum}>{r.num}</Text>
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
  }, [current, version]);

  return (
    <ScrollView
      ref={scroll}
      style={s.scroll}
      contentContainerStyle={s.body}
      onLayout={(e) => (viewport.current.h = e.nativeEvent.layout.height)}
      onScroll={(e) => (viewport.current.y = e.nativeEvent.contentOffset.y)}
      scrollEventThrottle={32}
      keyboardShouldPersistTaps="handled"
    >
      {rows.length ? rows : <Text style={s.empty}>Make a move on the board, or load a position.</Text>}
      {footer}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  scroll: { flex: 1 },
  body: { paddingVertical: space(2), paddingRight: space(4) },
  empty: { fontFamily: font.sans, fontSize: 14, color: color.text3, paddingHorizontal: space(4), paddingVertical: space(2) },
  tr: { flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  trNum: { width: NUM_W + space(4), paddingRight: space(3), textAlign: 'right', fontFamily: font.mono, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  trCell: { flex: 1, alignItems: 'flex-start' },
  gap: { fontFamily: font.mono, fontSize: 14, color: color.text3, paddingHorizontal: space(2) },
  tm: { height: 30, justifyContent: 'center', paddingHorizontal: space(2), borderRadius: 3, borderLeftWidth: 2, borderLeftColor: 'transparent' },
  tmOn: { backgroundColor: color.raised, borderLeftColor: color.accent },
  tmPressed: { backgroundColor: color.surface },
  tmText: { fontFamily: font.mono, fontSize: 15, color: color.text },
  nag: { color: color.accentInk },
  tvar: {
    marginLeft: NUM_W + space(4),
    marginTop: space(1),
    marginBottom: space(2),
    paddingLeft: space(3),
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: color.ruleStrong,
  },
  tvarText: { fontFamily: font.mono, fontSize: 14, lineHeight: 26, color: color.text2 },
  vm: { color: color.text2 },
  vmOn: { color: color.text, backgroundColor: color.raised },
  num: { color: color.text3 },
  paren: { color: color.text3 },
  inlineComment: { fontFamily: font.sans, fontSize: 13, color: color.text2 },
  blockComment: { marginLeft: NUM_W + space(4), marginTop: space(1), marginBottom: space(2), fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
});
