import { nodeAt, nodesOn, type Path, type TreeNode } from '../analysis/tree';
import { fenKey } from '../chess/position';
import type { EarlierMove } from '../explain/explainMove';
import type { Color } from '../types';
import { nextReview } from './puzzles';

/** recall: play the chapter's own move. find: play any good move. */
export type PracticeKind = 'recall' | 'find';

/** One position to practise. */
export interface PracticeItem {
  kind: PracticeKind;
  /** Where it is saved, if it is: only then does a miss come back later. */
  studyId?: string;
  chapterId?: string;
  fen: string;
  side: Color;
  orientation: 'white' | 'black';
  earlier: EarlierMove[];
  /** recall: the chapter's move, and other moves it has here. */
  answer?: string;
  also?: string[];
  /** The chapter's note on the answer. */
  note?: string;
}

/** When a missed position comes back. */
export interface StudyReview {
  id: string;
  studyId: string;
  chapterId: string;
  kind: PracticeKind;
  fenKey: string;
  step: number;
  dueAt: number;
}

export function reviewId(i: { studyId: string; chapterId: string; kind: PracticeKind; fenKey: string }): string {
  return `${i.studyId}|${i.chapterId}|${i.kind}|${i.fenKey}`;
}

type Place = Pick<PracticeItem, 'studyId' | 'chapterId' | 'orientation'>;

const turnOf = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'b' : 'w');

function earlierAt(root: TreeNode, path: Path): EarlierMove[] {
  const nodes = nodesOn(root, path);
  return nodes.slice(1).map((n, i) => ({ fenBefore: nodes[i]!.fen, uci: n.uci!, san: n.san! }));
}

function recallItem(root: TreeNode, path: Path, place: Place): PracticeItem | undefined {
  const node = nodeAt(root, path);
  const [main, ...rest] = node?.children ?? [];
  if (!node || !main) return undefined;
  return { ...place, kind: 'recall', fen: node.fen, side: turnOf(node.fen), earlier: earlierAt(root, path), answer: main.uci!, also: rest.map((c) => c.uci!), note: main.comment };
}

export function findItem(root: TreeNode, path: Path, place: Place): PracticeItem | undefined {
  const node = nodeAt(root, path);
  return node && { ...place, kind: 'find', fen: node.fen, side: turnOf(node.fen), earlier: earlierAt(root, path) };
}

/**
 * Every decision `side` makes in a chapter, in playing order: its own main
 * move each time, against every reply the chapter has. A position reached
 * twice is asked once.
 */
export function recallItems(root: TreeNode, side: Color, place: Place): PracticeItem[] {
  const out: PracticeItem[] = [];
  const asked = new Set<string>();
  const walk = (node: TreeNode, path: Path) => {
    const mine = turnOf(node.fen) === side;
    const key = fenKey(node.fen);
    if (mine && node.children.length && !asked.has(key)) {
      asked.add(key);
      out.push(recallItem(root, path, place)!);
    }
    for (const c of mine ? node.children.slice(0, 1) : node.children) walk(c, [...path, c.id]);
  };
  walk(root, []);
  return out;
}

/** The scheduled positions of one chapter as it is now. One that is gone from the chapter comes back undefined. */
export function reviewItems(root: TreeNode, reviews: readonly StudyReview[], orientation: 'white' | 'black'): (PracticeItem | undefined)[] {
  const places = new Map<string, Path>();
  const walk = (node: TreeNode, path: Path) => {
    const key = fenKey(node.fen);
    // The first place with a continuation: a transposition may end where another line goes on.
    const known = places.get(key);
    if (!known || (!nodeAt(root, known)!.children.length && node.children.length)) places.set(key, path);
    for (const c of node.children) walk(c, [...path, c.id]);
  };
  walk(root, []);
  return reviews.map((r) => {
    const path = places.get(r.fenKey);
    const place = { studyId: r.studyId, chapterId: r.chapterId, orientation };
    return path && (r.kind === 'recall' ? recallItem(root, path, place) : findItem(root, path, place));
  });
}

/**
 * What a result does to the schedule: a new or later date, `null` to take the
 * position off it, or undefined to leave everything as it is.
 */
export function afterPractice(item: PracticeItem, before: StudyReview | undefined, solved: boolean, now: number): StudyReview | null | undefined {
  const { studyId, chapterId, kind } = item;
  if (!studyId || !chapterId) return undefined;
  // Getting it right ahead of time doesn't push it further away.
  if (solved && (!before || before.dueAt > now)) return undefined;
  const key = fenKey(item.fen);
  const id = reviewId({ studyId, chapterId, kind, fenKey: key });
  const next = nextReview(before && { puzzleId: id, step: before.step, dueAt: before.dueAt }, id, solved, now);
  return next ? { id, studyId, chapterId, kind, fenKey: key, step: next.step, dueAt: next.dueAt } : null;
}
