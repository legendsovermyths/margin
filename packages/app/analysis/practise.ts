import { create } from 'zustand';
import { pgnToTree, type Path, type TreeNode } from '@margin/core/analysis/tree';
import { isError } from '@margin/core/classify/classify';
import { fenKey, fenOf, legalMoveFromUci, positionFromFen, sanOfUci } from '@margin/core/chess/position';
import { explainMove, type MoveExplanation } from '@margin/core/explain/explainMove';
import { afterPractice, findItem, recallItems, reviewId, reviewItems, type PracticeItem } from '@margin/core/trainer/studyPractice';
import { evalPosition } from '@margin/core/engine/requests';
import type { Color } from '@margin/core/types';
import type { StudyReviewRow, StudyRow } from '../db/rows';
import { useBoard, useCompare, usePreview, type AnalysisSource } from './board';
import type { ExplainEngine } from './explain';

// Practising positions on the analysis board, the same in both apps. A session
// has its own position: the analysis under it isn't touched, and its moves,
// which hold the answers, are hidden until the session ends.

export interface PractiseStorage {
  allStudies(): Promise<StudyRow[]>;
  allStudyReviews(): Promise<StudyReviewRow[]>;
  getStudyReview(id: string): Promise<StudyReviewRow | undefined>;
  putStudyReview(r: StudyReviewRow): Promise<void>;
  deleteStudyReview(id: string): Promise<void>;
}

let storage: PractiseStorage | undefined;
export function setPractiseStorage(s: PractiseStorage): void {
  storage = s;
}

/**
 * ask: waiting for a move. checking: the engine looks at it. wrong: try again.
 * right: it was good. shown: the answer is on the board. finished: no more positions.
 */
export type PractisePhase = 'ask' | 'checking' | 'wrong' | 'right' | 'shown' | 'finished';

export interface PractiseSession {
  items: PracticeItem[];
  at: number;
  phase: PractisePhase;
  orientation: 'white' | 'black';
  /** The move on the board after the position, if any. */
  played?: string;
  /** What to say about it. */
  message?: string;
  /** Why the good move works; draws on the board too. */
  explanation?: MoveExplanation;
  /** The current position was missed at least once. */
  missed: boolean;
  /** Positions right at the first try, and the others. */
  right: number;
  misses: PracticeItem[];
}

interface PractiseState {
  session?: PractiseSession;
  start(items: PracticeItem[]): void;
  play(uci: string, engine: ExplainEngine | undefined): void;
  retry(): void;
  show(engine: ExplainEngine | undefined): void;
  next(): void;
  flip(): void;
  stop(): void;
}

/** A moment to see your move before the chapter's reply. */
const REPLY_MS = 450;

let search: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function cancel(): void {
  search?.abort();
  search = undefined;
  clearTimeout(timer);
}

/** Write a result to the schedule. Only the first one for a position in a session counts. */
async function schedule(item: PracticeItem, solved: boolean): Promise<void> {
  if (!storage || !item.studyId || !item.chapterId) return;
  const id = reviewId({ studyId: item.studyId, chapterId: item.chapterId, kind: item.kind, fenKey: fenKey(item.fen) });
  const next = afterPractice(item, await storage.getStudyReview(id), solved, Date.now());
  if (next) await storage.putStudyReview(next);
  else if (next === null) await storage.deleteStudyReview(id);
}

export const usePractise = create<PractiseState>((set, get) => {
  const patch = (p: Partial<PractiseSession>) => set(({ session }) => ({ session: session && { ...session, ...p } }));
  const record = (item: PracticeItem, solved: boolean) => void schedule(item, solved).catch((e: Error) => console.error('[practise] could not save progress:', e));
  const miss = () => {
    const { session: s } = get();
    const item = s?.items[s.at];
    if (!s || !item || s.missed) return;
    patch({ missed: true, misses: [...s.misses, item] });
    record(item, false);
  };
  const right = () => {
    const { session: s } = get();
    const item = s?.items[s.at];
    if (!s || !item || s.missed) return;
    patch({ right: s.right + 1 });
    record(item, true);
  };
  const engineFor = (engine: ExplainEngine, ctrl: AbortController) => ({
    evaluate: (fens: string[]) => engine.evaluate(fens.map(evalPosition), { ...engine.budget, exact: false }, ctrl.signal),
    probeTablebase: engine.probeTablebase,
  });
  /** Run a search for the current position; its answer is dropped if the session has moved on. */
  const withEngine = (engine: ExplainEngine | undefined, run: (services: ReturnType<typeof engineFor>) => Promise<() => void>) => {
    cancel();
    if (!engine) {
      patch({ phase: 'ask', played: undefined, message: 'Stockfish is not ready' });
      return;
    }
    const ctrl = (search = new AbortController());
    run(engineFor(engine, ctrl)).then(
      (done) => !ctrl.signal.aborted && done(),
      (e: Error) => {
        if (ctrl.signal.aborted || e.name === 'AbortError') return;
        console.error('[practise]', e);
        patch({ phase: 'ask', played: undefined, message: 'That move could not be checked. Try again.' });
      },
    );
  };

  return {
    start(items) {
      cancel();
      if (!items.length) return;
      usePreview.getState().clear();
      useCompare.getState().close();
      set({ session: { items, at: 0, phase: 'ask', orientation: items[0]!.orientation, missed: false, right: 0, misses: [] } });
    },

    play(uci, engine) {
      const { session: s } = get();
      const item = s?.items[s.at];
      if (!s || !item || s.phase !== 'ask') return;
      const san = sanOfUci(item.fen, uci);
      if (!san) return;
      if (item.kind === 'recall') {
        if (uci === item.answer) {
          right();
          patch({ phase: 'right', played: uci, message: item.note });
          // A note is there to be read; otherwise play goes on by itself.
          if (!item.note) timer = setTimeout(() => get().next(), REPLY_MS);
        } else if (item.also?.includes(uci)) {
          patch({ phase: 'wrong', played: uci, message: `${san} is in the chapter too, but not as its main move.` });
        } else {
          miss();
          patch({ phase: 'wrong', played: uci, message: `${san} is not the move in this chapter.` });
        }
        return;
      }
      patch({ phase: 'checking', played: uci, message: undefined });
      withEngine(engine, async (services) => {
        const r = await explainMove({ fen: item.fen, uci, earlier: item.earlier }, services);
        return () => {
          if (r && !isError(r.classification.cls)) {
            right();
            patch({ phase: 'right', message: r.text, explanation: r });
          } else {
            miss();
            patch({ phase: 'wrong', message: refutation(san, r) });
          }
        };
      });
    },

    retry() {
      if (get().session?.phase === 'wrong') patch({ phase: 'ask', played: undefined, message: undefined });
    },

    show(engine) {
      const { session: s } = get();
      const item = s?.items[s.at];
      if (!s || !item || !['ask', 'wrong'].includes(s.phase)) return;
      if (item.kind === 'recall') {
        miss();
        patch({ phase: 'shown', played: item.answer, message: item.note });
        return;
      }
      patch({ phase: 'checking', played: undefined, message: undefined });
      withEngine(engine, async (services) => {
        const [before] = await services.evaluate([item.fen]);
        const best = before?.lines[0]?.pvUci[0];
        const r = best ? await explainMove({ fen: item.fen, uci: best, earlier: item.earlier }, services) : undefined;
        if (!r) throw new Error('No move found');
        return () => {
          miss();
          patch({ phase: 'shown', played: r.uci, message: r.text, explanation: r });
        };
      });
    },

    next() {
      cancel();
      const { session: s } = get();
      if (!s || !['right', 'shown'].includes(s.phase)) return;
      // One position has nothing to sum up.
      if (s.items.length === 1) return get().stop();
      const item = s.items[s.at + 1];
      patch({ phase: item ? 'ask' : 'finished', at: item ? s.at + 1 : s.at, orientation: item && item.orientation !== s.items[s.at]!.orientation ? item.orientation : s.orientation, played: undefined, message: undefined, explanation: undefined, missed: false });
    },

    flip() {
      const { session: s } = get();
      if (s) patch({ orientation: s.orientation === 'white' ? 'black' : 'white' });
    },

    stop() {
      cancel();
      set({ session: undefined });
    },
  };
});

// Opening another board, or changing this one, ends the session.
useBoard.subscribe((s, prev) => {
  if (s.root !== prev.root || s.headers !== prev.headers) usePractise.getState().stop();
});

/** What is wrong with a move, without giving the better one away. */
function refutation(san: string, r: MoveExplanation | undefined): string {
  const f = r?.facts;
  const reply = f?.replyLineSan[0];
  if (r?.after.terminal === 'stalemate') return `${san} is stalemate.`;
  const mate = f?.allowsMateIn ?? f?.hastensMate?.to;
  if (reply && mate) return `${san} allows ${reply}, with mate${mate > 1 ? ` in ${mate}` : ''}.`;
  if (reply && (f?.loses || f?.materialLost || f?.loose || f?.ignoredThreat || f?.lineLoss)) return `${san} runs into ${reply}.`;
  return `There is something better than ${san}.`;
}

// ---------- What there is to practise ----------

const placeOf = (source: AnalysisSource, orientation: 'white' | 'black') => ({
  studyId: source.kind === 'chapter' ? source.studyId : undefined,
  chapterId: source.kind === 'chapter' ? source.chapterId : undefined,
  orientation,
});

/** The moves of the board's lines for the side at the bottom. */
export function boardRecall(root: TreeNode, source: AnalysisSource, orientation: 'white' | 'black'): PracticeItem[] {
  return recallItems(root, orientation === 'white' ? 'w' : 'b', placeOf(source, orientation));
}

export function boardFind(root: TreeNode, path: Path, source: AnalysisSource, orientation: 'white' | 'black'): PracticeItem[] {
  const item = findItem(root, path, placeOf(source, orientation));
  return item ? [item] : [];
}

/** Missed positions that are back, by study. Those of a deleted study or chapter don't count. */
export function dueByStudy(studies: readonly StudyRow[], reviews: readonly StudyReviewRow[], now: number): Map<string, StudyReviewRow[]> {
  const chapters = new Set(studies.flatMap((s) => s.chapters.map((c) => `${s.id}|${c.id}`)));
  const out = new Map<string, StudyReviewRow[]>();
  for (const r of reviews) if (r.dueAt <= now && chapters.has(`${r.studyId}|${r.chapterId}`)) out.set(r.studyId, [...(out.get(r.studyId) ?? []), r]);
  return out;
}

/** Practise what is due, in one study or all of them. Positions that were edited out of their chapter are let go. */
export async function startDue(studyId?: string): Promise<number> {
  if (!storage) return 0;
  const [studies, reviews] = await Promise.all([storage.allStudies(), storage.allStudyReviews()]);
  const due = dueByStudy(studies, reviews, Date.now());
  const items: PracticeItem[] = [];
  for (const s of studies) {
    if (studyId && s.id !== studyId) continue;
    for (const c of s.chapters) {
      const mine = (due.get(s.id) ?? []).filter((r) => r.chapterId === c.id);
      const root = mine.length ? pgnToTree(c.pgn)?.root : undefined;
      if (!root) continue;
      for (const [i, item] of reviewItems(root, mine, c.orientation).entries()) {
        if (item) items.push(item);
        else await storage.deleteStudyReview(mine[i]!.id);
      }
    }
  }
  usePractise.getState().start(items);
  return items.length;
}

// ---------- What to show ----------

export interface PractiseView {
  session: PractiseSession;
  item: PracticeItem;
  fen: string;
  /** The last move on the board: yours, the answer, or the one before the position. */
  lastUci?: string;
  /** The board takes a move. */
  open: boolean;
  /** "Find a good move for White" */
  task: string;
  /** "3 of 12" when there is more than one. */
  progress?: string;
}

const NAME = { w: 'White', b: 'Black' } as const;

export function practiseView(session: PractiseSession | undefined): PractiseView | undefined {
  const item = session?.items[session.at];
  if (!session || !item) return undefined;
  let fen = item.fen;
  if (session.played) {
    const pos = positionFromFen(fen);
    const move = legalMoveFromUci(pos, session.played);
    if (move) {
      pos.play(move);
      fen = fenOf(pos);
    }
  }
  return {
    session,
    item,
    fen,
    lastUci: session.played ?? item.earlier.at(-1)?.uci,
    open: session.phase === 'ask',
    task: item.kind === 'recall' ? `Play ${NAME[item.side]}'s move from the chapter` : `Find a good move for ${NAME[item.side]}`,
    progress: session.items.length > 1 ? `${session.at + 1} of ${session.items.length}` : undefined,
  };
}

/** What a finished session comes to. */
export function practiseSummary(s: PractiseSession): string {
  const n = s.items.length;
  const first = s.right === n ? `All ${n} right the first time.` : `${s.right} of ${n} right the first time.`;
  const back = s.misses.filter((i) => i.studyId).length;
  return back ? `${first} ${back === 1 ? 'The one you missed comes' : `The ${back} you missed come`} back tomorrow.` : first;
}

/** The answer's move with a word on how it was reached. */
export function verdictText(s: PractiseSession): string | undefined {
  const item = s.items[s.at];
  const san = item && s.played ? sanOfUci(item.fen, s.played) : undefined;
  if (s.phase === 'right') return `${san} is right`;
  if (s.phase === 'shown') return item?.kind === 'recall' ? `The move is ${san}` : `${san} is best`;
  if (s.phase === 'wrong') return 'Not this one';
  return undefined;
}

// ---------- Playing it out ----------

export type PlayGoal = 'none' | 'win' | 'hold';

export const PLAY_GOALS: { id: PlayGoal; label: string }[] = [
  { id: 'none', label: 'Just play' },
  { id: 'win', label: 'Win it' },
  { id: 'hold', label: 'Hold it' },
];

/** How a game played out from a position ended, against what you set out to do. */
export function goalResult(fen: string, side: Color, goal: PlayGoal): string | undefined {
  const pos = positionFromFen(fen);
  const mate = pos.isCheckmate();
  if (!mate && !pos.isStalemate() && !pos.isInsufficientMaterial()) return undefined;
  const lost = mate && (pos.turn === 'white') === (side === 'w');
  const end = mate ? 'Checkmate' : pos.isStalemate() ? 'Stalemate' : 'Drawn';
  if (goal === 'none') return end;
  const reached = goal === 'win' ? mate && !lost : !lost;
  return `${end}: ${reached ? 'you did it' : goal === 'win' ? 'not the win you were after' : 'it did not hold'}`;
}

