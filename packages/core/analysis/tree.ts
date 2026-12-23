import { makeSan, parseSan } from 'chessops/san';
import { ChildNode, Node, isMate, makeComment, makePgn, parseComment, parsePgn, startingPosition, type PgnNodeData } from 'chessops/pgn';
import { makeSquare, parseSquare } from 'chessops/util';
import { INITIAL_FEN, fenOf, legalMoveFromUci, positionFromFen, standardUci, tryPositionFromFen } from '../chess/position';

export type ShapeColor = 'green' | 'red' | 'blue' | 'yellow';

/** A drawn arrow (orig→dest) or circle (dest omitted). */
export interface Shape {
  orig: string;
  dest?: string;
  color: ShapeColor;
}

/** An evaluation as PGN keeps it, from White's point of view. */
export type SavedEval = { cp: number; depth?: number } | { mate: number; depth?: number };

export interface TreeNode {
  id: string;
  /** Plies from the root position (root = 0). */
  ply: number;
  fen: string;
  uci?: string;
  san?: string;
  comment?: string;
  nags?: number[];
  shapes?: Shape[];
  /** An evaluation that came with the PGN. */
  eval?: SavedEval;
  /** children[0] is the main continuation; the rest are variations. */
  children: TreeNode[];
}

/** The list of node ids from the root to a node (the root itself is []). */
export type Path = string[];

let seq = 0;
const newId = () => `n${(++seq).toString(36)}`;

export function createTree(fen = INITIAL_FEN): TreeNode {
  return { id: 'root', ply: 0, fen, children: [] };
}

export function nodeAt(root: TreeNode, path: Path): TreeNode | undefined {
  let n: TreeNode | undefined = root;
  for (const id of path) {
    n = n.children.find((c) => c.id === id);
    if (!n) return undefined;
  }
  return n;
}

/** Nodes along a path, root first. */
export function nodesOn(root: TreeNode, path: Path): TreeNode[] {
  const out = [root];
  let n = root;
  for (const id of path) {
    const c = n.children.find((x) => x.id === id);
    if (!c) break;
    out.push(c);
    n = c;
  }
  return out;
}

/**
 * A copy of the tree that can be edited at any node along `path` without
 * changing the original. Everything off the path is shared, so keeping old
 * versions for undo is cheap.
 */
export function forkPath(root: TreeNode, path: Path): TreeNode {
  const copy = (n: TreeNode): TreeNode => ({ ...n, children: [...n.children] });
  const out = copy(root);
  let n = out;
  for (const id of path) {
    const i = n.children.findIndex((c) => c.id === id);
    if (i < 0) break;
    n = n.children[i] = copy(n.children[i]!);
  }
  return out;
}

/** A path as child positions, which survive a PGN round trip (ids don't). */
export function pathToIndexes(root: TreeNode, path: Path): number[] {
  return nodesOn(root, path).slice(0, -1).map((n, i) => n.children.findIndex((c) => c.id === path[i]));
}

export function pathFromIndexes(root: TreeNode, indexes: readonly number[]): Path {
  const path: Path = [];
  let n = root;
  for (const i of indexes) {
    const c = n.children[i];
    if (!c) break;
    path.push(c.id);
    n = c;
  }
  return path;
}

/** Path following first children from `from` to the end of the line. */
export function mainlinePath(root: TreeNode, from: Path = []): Path {
  const path = [...from];
  let n = nodeAt(root, from);
  while (n && n.children[0]) {
    n = n.children[0];
    path.push(n.id);
  }
  return path;
}

export function isMainline(root: TreeNode, path: Path): boolean {
  let n = root;
  for (const id of path) {
    if (n.children[0]?.id !== id) return false;
    n = n.children[0];
  }
  return true;
}

/**
 * Play a UCI move at `path`. Reuses an existing child with the same move,
 * otherwise appends a new child (a variation if a continuation exists).
 * Returns the path to the resulting node, or undefined if the move is illegal.
 */
export function addMove(root: TreeNode, path: Path, uci: string): Path | undefined {
  const parent = nodeAt(root, path);
  if (!parent) return undefined;
  const pos = tryPositionFromFen(parent.fen);
  if (!pos) return undefined;
  const move = legalMoveFromUci(pos, uci);
  if (!move) return undefined;
  const std = standardUci(pos, move);
  const existing = parent.children.find((c) => c.uci === std);
  if (existing) return [...path, existing.id];
  const san = makeSan(pos, move);
  pos.play(move);
  const child: TreeNode = { id: newId(), ply: parent.ply + 1, fen: fenOf(pos), uci: std, san, children: [] };
  parent.children.push(child);
  return [...path, child.id];
}

/** Play several UCI moves from `path`; stops at the first illegal one. */
export function addLine(root: TreeNode, path: Path, ucis: readonly string[]): Path {
  let p = path;
  for (const u of ucis) {
    const next = addMove(root, p, u);
    if (!next) break;
    p = next;
  }
  return p;
}

/** Remove the node at `path` and everything after it. Returns the parent's path. */
export function deleteAt(root: TreeNode, path: Path): Path {
  if (!path.length) return path;
  const parentPath = path.slice(0, -1);
  const parent = nodeAt(root, parentPath);
  if (parent) parent.children = parent.children.filter((c) => c.id !== path[path.length - 1]);
  return parentPath;
}

/** Make the line through `path` the main line at every branch along it. */
export function promoteToMainline(root: TreeNode, path: Path): void {
  let n = root;
  for (const id of path) {
    const i = n.children.findIndex((c) => c.id === id);
    if (i < 0) return;
    if (i > 0) n.children.unshift(n.children.splice(i, 1)[0]!);
    n = n.children[0]!;
  }
}

/** Move the variation at `path` one place up among its siblings. */
export function promoteVariation(root: TreeNode, path: Path): void {
  const parent = nodeAt(root, path.slice(0, -1));
  if (!parent) return;
  const i = parent.children.findIndex((c) => c.id === path[path.length - 1]);
  if (i > 0) [parent.children[i - 1], parent.children[i]] = [parent.children[i]!, parent.children[i - 1]!];
}

export function countNodes(root: TreeNode): number {
  return 1 + root.children.reduce((a, c) => a + countNodes(c), 0);
}

// ---------- PGN ----------

function pgnComment(n: TreeNode, ev: SavedEval | undefined = n.eval): string {
  const shapes = (n.shapes ?? []).map((s) => ({ color: s.color, from: parseSquare(s.orig)!, to: parseSquare(s.dest ?? s.orig)! }));
  const evaluation = ev && ('mate' in ev ? { mate: ev.mate, depth: ev.depth } : { pawns: ev.cp / 100, depth: ev.depth });
  return makeComment({ text: n.comment, shapes, evaluation });
}

/** Put the text, shapes and evaluation of PGN comments on a node. */
function readComments(n: TreeNode, comments: readonly string[] | undefined): void {
  const texts: string[] = [];
  const shapes: Shape[] = [];
  for (const c of comments ?? []) {
    const parsed = parseComment(c);
    if (parsed.text) texts.push(parsed.text);
    const e = parsed.evaluation;
    if (e) n.eval = isMate(e) ? { mate: e.mate, depth: e.depth } : { cp: Math.round(e.pawns * 100), depth: e.depth };
    for (const s of parsed.shapes) shapes.push({ orig: makeSquare(s.from), dest: s.from === s.to ? undefined : makeSquare(s.to), color: s.color });
  }
  if (texts.length) n.comment = texts.join(' ');
  if (shapes.length) n.shapes = shapes;
}

function toPgnData(n: TreeNode, ev?: SavedEval): PgnNodeData {
  const comment = pgnComment(n, ev ?? n.eval);
  return { san: n.san!, comments: comment ? [comment] : undefined, nags: n.nags?.length ? n.nags : undefined };
}

/** Export the tree (variations, comments, NAGs and drawn shapes) as PGN, with the evaluations `evalOf` knows. */
export function treeToPgn(root: TreeNode, headers: Record<string, string> = {}, evalOf?: (fen: string) => SavedEval | undefined): string {
  const h = new Map<string, string>();
  for (const k of ['Event', 'Site', 'Date', 'White', 'Black', 'Result']) h.set(k, headers[k] ?? (k === 'Result' ? '*' : '?'));
  for (const [k, v] of Object.entries(headers)) h.set(k, v);
  if (root.fen !== INITIAL_FEN) {
    h.set('SetUp', '1');
    h.set('FEN', root.fen);
  }
  const conv = (src: TreeNode, dst: Node<PgnNodeData>) => {
    for (const c of src.children) {
      const cn = new ChildNode<PgnNodeData>(toPgnData(c, evalOf?.(c.fen)));
      dst.children.push(cn);
      conv(c, cn);
    }
  };
  const moves = new Node<PgnNodeData>();
  conv(root, moves);
  const rootComment = pgnComment(root);
  return makePgn({ headers: h, moves, comments: rootComment ? [rootComment] : undefined });
}

export interface ImportedTree {
  root: TreeNode;
  headers: Record<string, string>;
}

/** Import the first game of a PGN, keeping variations, comments, NAGs and [%cal]/[%csl] shapes. */
export function pgnToTree(text: string): ImportedTree | undefined {
  const [game] = parsePgn(text);
  if (!game) return undefined;
  const start = startingPosition(game.headers);
  if (start.isErr) return undefined;
  const headers: Record<string, string> = {};
  for (const [k, v] of game.headers) headers[k] = v;
  const root = createTree(fenOf(start.value));
  readComments(root, game.comments);
  const walk = (src: Node<PgnNodeData>, dst: TreeNode) => {
    for (const child of src.children) {
      const pos = positionFromFen(dst.fen);
      const move = parseSan(pos, child.data.san);
      if (!move) continue;
      const path = addMove(dst, [], standardUci(pos, move));
      if (!path) continue;
      const node = nodeAt(dst, path)!;
      readComments(node, child.data.comments);
      if (child.data.nags?.length) node.nags = [...child.data.nags];
      walk(child, node);
    }
  };
  walk(game.moves, root);
  return { root, headers };
}

/** "Ann – Bob" from a PGN's headers, when it names both players. */
export function playersTitle(h: Record<string, string>): string | undefined {
  const named = (x: string | undefined) => !!x && !/^\?+$/.test(x);
  return named(h.White) && named(h.Black) ? `${h.White} – ${h.Black}` : undefined;
}

// ---------- bookmarks ----------

/** PGN's mark for a position worth a diagram. Programs that don't use it leave it alone. */
export const BOOKMARK = 220;

export const isBookmarked = (n: TreeNode) => !!n.nags?.includes(BOOKMARK);

export interface Bookmark {
  path: Path;
  node: TreeNode;
  /** The start of the move's note. */
  title?: string;
}

/** Every bookmarked move, in the order of the tree. */
export function bookmarks(root: TreeNode): Bookmark[] {
  const out: Bookmark[] = [];
  const walk = (n: TreeNode, path: Path) => {
    if (isBookmarked(n)) out.push({ path, node: n, title: noteTitle(n.comment) });
    for (const c of n.children) walk(c, [...path, c.id]);
  };
  walk(root, []);
  return out;
}

const TITLE_LENGTH = 32;

function noteTitle(note: string | undefined): string | undefined {
  const line = note?.trim().split(/\n|(?<=[.!?])\s/)[0]?.replace(/\.$/, '');
  if (!line) return undefined;
  if (line.length <= TITLE_LENGTH) return line;
  const cut = line.slice(0, TITLE_LENGTH);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 12 ? cut.lastIndexOf(' ') : TITLE_LENGTH)}…`;
}

// ---------- utilities ----------

/** FEN with the side to move swapped (a "null move"), for threat analysis. Undefined when either side is in check. */
export function nullMoveFen(fen: string): string | undefined {
  const pos = tryPositionFromFen(fen);
  if (!pos || pos.isCheck()) return undefined;
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  const out = parts.join(' ');
  const next = tryPositionFromFen(out);
  return next && !next.isCheck() ? out : undefined;
}

/** Full-move number and side for a node, given the root FEN. */
export function moveNumberOf(node: TreeNode, rootFen: string): { n: number; white: boolean } {
  const parts = rootFen.split(' ');
  const startFull = Number(parts[5] ?? '1') || 1;
  const offset = parts[1] === 'b' ? 1 : 0;
  const idx = node.ply - 1 + offset;
  return { n: startFull + Math.floor(idx / 2), white: idx % 2 === 0 };
}

/** NAG symbols offered in the annotation bar. */
export const NAGS: { nag: number; symbol: string; label: string }[] = [
  { nag: 1, symbol: '!', label: 'Good move' },
  { nag: 2, symbol: '?', label: 'Mistake' },
  { nag: 3, symbol: '!!', label: 'Brilliant move' },
  { nag: 4, symbol: '??', label: 'Blunder' },
  { nag: 5, symbol: '!?', label: 'Interesting move' },
  { nag: 6, symbol: '?!', label: 'Dubious move' },
];
