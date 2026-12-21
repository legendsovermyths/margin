import type { StudyChapter, StudyRow } from '@margin/app/db/rows';
import { createTree, pgnToTree, type TreeNode } from '@margin/core/analysis/tree';
import { INITIAL_FEN, pvToSan, tryPositionFromFen } from '@margin/core/chess/position';
import type { LiveEvent } from '@margin/core/engine/types';
import { lineWinWhite } from '@margin/core/maths/winprob';

// Pure helpers for the analysis board, kept apart from the app so they can be tested in Node.

// ---------- Studies ----------

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const EMPTY_PGN = '[Event "?"]\n[Result "*"]\n\n*';

export function newStudy(name: string, first: Omit<StudyChapter, 'id'> | undefined, now: number, id = newId): StudyRow {
  const chapter: StudyChapter = { id: id(), name: first?.name ?? 'Chapter 1', pgn: first?.pgn ?? EMPTY_PGN, orientation: first?.orientation ?? 'white' };
  return { id: id(), name, createdAt: now, updatedAt: now, chapters: [chapter] };
}

export function withChapter(s: StudyRow, chapter: StudyChapter, now: number): StudyRow {
  return { ...s, chapters: [...s.chapters, chapter], updatedAt: now };
}

export function patchChapter(s: StudyRow, chapterId: string, patch: Partial<Omit<StudyChapter, 'id'>>, now: number): StudyRow {
  return { ...s, chapters: s.chapters.map((c) => (c.id === chapterId ? { ...c, ...patch } : c)), updatedAt: now };
}

export function withoutChapter(s: StudyRow, chapterId: string, now: number): StudyRow {
  return { ...s, chapters: s.chapters.filter((c) => c.id !== chapterId), updatedAt: now };
}

/** All chapters as one multi-game PGN, each tagged with the study and chapter names. */
export function studyPgn(s: StudyRow): string {
  return s.chapters
    .map((c) => {
      const body = c.pgn.replace(/^\[Event "[^"]*"\]\n?/m, '');
      return `[Event "${s.name.replace(/"/g, "'")}: ${c.name.replace(/"/g, "'")}"]\n${body.trim()}`;
    })
    .join('\n\n');
}

// ---------- Moves ----------

/** "16. Qg3 Nh5 17. Qg4" from a position's FEN and a UCI line. */
export function numberedLine(fen: string, pv: readonly string[], max = 10): string {
  const sans = pvToSan(fen, pv, max);
  const parts = fen.split(' ');
  let n = Number(parts[5] ?? '1') || 1;
  let white = parts[1] !== 'b';
  const out: string[] = [];
  sans.forEach((san, i) => {
    if (white) out.push(`${n}. ${san}`);
    else out.push(i === 0 ? `${n}… ${san}` : san);
    if (!white) n++;
    white = !white;
  });
  return out.join(' ');
}

/** Where the board is, under it, when no opening is known: the move, and whether it began from a set-up position. */
export function boardPlace(rootFen: string, fen: string): string {
  if (fen === INITIAL_FEN) return 'Starting position';
  const move = Number(fen.split(' ')[5]) || 1;
  return rootFen === INITIAL_FEN ? `Move ${move}` : `Set-up position, move ${move}`;
}

/** White's chances (0–100) for the margin from the live engine; undefined until it has a line. */
export function marginWin(ev: Pick<LiveEvent, 'fen' | 'lines' | 'terminal'> | undefined): number | undefined {
  if (!ev) return undefined;
  if (ev.terminal === 'checkmate') return ev.fen.split(' ')[1] === 'w' ? 0 : 100;
  if (ev.terminal) return 50;
  return ev.lines[0] ? lineWinWhite(ev.lines[0]) : undefined;
}

// ---------- Loading a position or game ----------

export type Loaded =
  | { kind: 'fen'; root: TreeNode }
  | { kind: 'pgn'; root: TreeNode; headers: Record<string, string>; title?: string }
  | { kind: 'error'; message: string };

/** A pasted FEN (missing fields filled in) or PGN, read as the desktop's load sheet reads it. */
export function parseLoadInput(text: string): Loaded {
  const t = text.trim();
  const fenLike = /^([pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+(\s|$)/.test(t);
  if (fenLike) {
    const parts = t.split(/\s+/);
    const full = [parts[0], parts[1] ?? 'w', parts[2] ?? '-', parts[3] ?? '-', parts[4] ?? '0', parts[5] ?? '1'].join(' ');
    if (!tryPositionFromFen(full)) return { kind: 'error', message: 'That FEN is not a legal position.' };
    return { kind: 'fen', root: createTree(full) };
  }
  const imported = pgnToTree(t);
  if (!imported || !imported.root.children.length) return { kind: 'error', message: 'Could not read any moves from that PGN.' };
  const h = imported.headers;
  return { kind: 'pgn', root: imported.root, headers: h, title: h.White && h.Black ? `${h.White} – ${h.Black}` : undefined };
}

/** A file name for an exported PGN. */
export function pgnFileName(title: string): string {
  return `${title.replace(/[^\w.-]+/g, '_')}.pgn`;
}

// ---------- Explorer ----------

export function pct(n: number, total: number): number {
  return total ? Math.round((n / total) * 100) : 0;
}

/** White, draw and black shares in whole percent that add up to 100. */
export function resultShares(white: number, draws: number, black: number): { w: number; d: number; b: number } {
  const t = white + draws + black;
  const w = pct(white, t);
  const d = pct(draws, t);
  return { w, d, b: t ? 100 - w - d : 0 };
}

export function compact(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(n);
}
