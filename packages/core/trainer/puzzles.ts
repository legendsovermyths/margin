import { tryPositionFromFen, legalMoveFromUci, standardUci } from '../chess/position';
import { chesscomToLichess, lichessToChesscom } from '../level/rating';

/** A puzzle from the Lichess database: `moves[0]` is the opponent's move, then the solution alternates. */
export interface Puzzle {
  id: string;
  fen: string;
  moves: string[];
  rating: number;
  rd: number;
  popularity: number;
  plays: number;
  themes: string[];
  /** Path on lichess.org, e.g. "game/abc123/black#48". */
  game?: string;
  /** Extra moves accepted at the first solution step (puzzles from your own games). */
  accept?: string[];
  /** For puzzles from your games: the Margin game id and the ply of your move. */
  source?: { gameId: string; ply: number; played: string };
}

// ---------- Themes ----------

export interface ThemeInfo {
  id: string;
  label: string;
  group: ThemeGroup;
}

export type ThemeGroup = 'Motifs' | 'Mates' | 'Goals' | 'Phases' | 'Endgames' | 'Length' | 'Origin';

const T = (id: string, label: string, group: ThemeGroup): ThemeInfo => ({ id, label, group });

/** Lichess puzzle themes, grouped for the picker. Unknown ids fall back to their raw name. */
export const THEMES: ThemeInfo[] = [
  T('fork', 'Fork', 'Motifs'),
  T('pin', 'Pin', 'Motifs'),
  T('skewer', 'Skewer', 'Motifs'),
  T('discoveredAttack', 'Discovered attack', 'Motifs'),
  T('discoveredCheck', 'Discovered check', 'Motifs'),
  T('doubleCheck', 'Double check', 'Motifs'),
  T('hangingPiece', 'Hanging piece', 'Motifs'),
  T('trappedPiece', 'Trapped piece', 'Motifs'),
  T('sacrifice', 'Sacrifice', 'Motifs'),
  T('deflection', 'Deflection', 'Motifs'),
  T('attraction', 'Attraction', 'Motifs'),
  T('clearance', 'Clearance', 'Motifs'),
  T('interference', 'Interference', 'Motifs'),
  T('intermezzo', 'Intermezzo', 'Motifs'),
  T('xRayAttack', 'X-ray attack', 'Motifs'),
  T('capturingDefender', 'Capture the defender', 'Motifs'),
  T('quietMove', 'Quiet move', 'Motifs'),
  T('defensiveMove', 'Defensive move', 'Motifs'),
  T('zugzwang', 'Zugzwang', 'Motifs'),
  T('exposedKing', 'Exposed king', 'Motifs'),
  T('kingsideAttack', 'Kingside attack', 'Motifs'),
  T('queensideAttack', 'Queenside attack', 'Motifs'),
  T('attackingF2F7', 'Attacking f2/f7', 'Motifs'),
  T('advancedPawn', 'Advanced pawn', 'Motifs'),
  T('promotion', 'Promotion', 'Motifs'),
  T('underPromotion', 'Underpromotion', 'Motifs'),
  T('enPassant', 'En passant', 'Motifs'),
  T('castling', 'Castling', 'Motifs'),
  T('collinearMove', 'Collinear move', 'Motifs'),
  T('mate', 'Checkmate', 'Mates'),
  T('mateIn1', 'Mate in 1', 'Mates'),
  T('mateIn2', 'Mate in 2', 'Mates'),
  T('mateIn3', 'Mate in 3', 'Mates'),
  T('mateIn4', 'Mate in 4', 'Mates'),
  T('mateIn5', 'Mate in 5 or more', 'Mates'),
  T('backRankMate', 'Back-rank mate', 'Mates'),
  T('smotheredMate', 'Smothered mate', 'Mates'),
  T('anastasiaMate', "Anastasia's mate", 'Mates'),
  T('arabianMate', 'Arabian mate', 'Mates'),
  T('bodenMate', "Boden's mate", 'Mates'),
  T('doubleBishopMate', 'Double bishop mate', 'Mates'),
  T('dovetailMate', 'Dovetail mate', 'Mates'),
  T('hookMate', 'Hook mate', 'Mates'),
  T('epauletteMate', 'Epaulette mate', 'Mates'),
  T('pillsburysMate', "Pillsbury's mate", 'Mates'),
  T('operaMate', 'Opera mate', 'Mates'),
  T('morphysMate', "Morphy's mate", 'Mates'),
  T('cornerMate', 'Corner mate', 'Mates'),
  T('triangleMate', 'Triangle mate', 'Mates'),
  T('swallowstailMate', 'Swallowtail mate', 'Mates'),
  T('killBoxMate', 'Kill box mate', 'Mates'),
  T('blindSwineMate', 'Blind swine mate', 'Mates'),
  T('vukovicMate', 'Vuković mate', 'Mates'),
  T('balestraMate', 'Balestra mate', 'Mates'),
  T('crushing', 'Crushing', 'Goals'),
  T('advantage', 'Advantage', 'Goals'),
  T('equality', 'Equality', 'Goals'),
  T('opening', 'Opening', 'Phases'),
  T('middlegame', 'Middlegame', 'Phases'),
  T('endgame', 'Endgame', 'Phases'),
  T('pawnEndgame', 'Pawn endgame', 'Endgames'),
  T('rookEndgame', 'Rook endgame', 'Endgames'),
  T('bishopEndgame', 'Bishop endgame', 'Endgames'),
  T('knightEndgame', 'Knight endgame', 'Endgames'),
  T('queenEndgame', 'Queen endgame', 'Endgames'),
  T('queenRookEndgame', 'Queen and rook endgame', 'Endgames'),
  T('oneMove', 'One move', 'Length'),
  T('short', 'Short (2 moves)', 'Length'),
  T('long', 'Long (3 moves)', 'Length'),
  T('veryLong', 'Very long (4+ moves)', 'Length'),
  T('master', 'From master games', 'Origin'),
  T('masterVsMaster', 'Master vs master', 'Origin'),
  T('superGM', 'Super GM games', 'Origin'),
];

const THEME_BY_ID = new Map(THEMES.map((t) => [t.id, t]));
export const themeLabel = (id: string) => THEME_BY_ID.get(id)?.label ?? id;
export const themeGroup = (id: string): ThemeGroup | undefined => THEME_BY_ID.get(id)?.group;

/** Themes that describe the tactic itself (used for strengths and weaknesses). */
export const SKILL_GROUPS: ReadonlySet<ThemeGroup> = new Set(['Motifs', 'Mates', 'Endgames', 'Phases']);

// ---------- Rating scales ----------

/** Converted ratings are estimates, so they are shown with "≈". */
export { chesscomToLichess, lichessToChesscom };

export interface Level {
  id: string;
  label: string;
  /** chess.com rating band this level is meant for. */
  chesscom: [number, number];
  /** Puzzle rating range (Lichess scale). */
  range: [number, number];
}

const lv = (id: string, label: string, lo: number, hi: number): Level => ({
  id,
  label,
  chesscom: [lo, hi],
  range: [chesscomToLichess(lo), chesscomToLichess(hi)],
});

export const LEVELS: Level[] = [
  lv('beginner', 'Beginner', 100, 800),
  lv('novice', 'Novice', 800, 1200),
  lv('intermediate', 'Intermediate', 1200, 1600),
  lv('advanced', 'Advanced', 1600, 2000),
  lv('expert', 'Expert', 2000, 2400),
  lv('master', 'Master', 2400, 3000),
];

// ---------- Solving ----------

export type MoveVerdict = 'correct' | 'complete' | 'wrong';

/**
 * Judge the solver's move at solution step `step` (an odd index into `moves`).
 * Any move that delivers checkmate is accepted, as on Lichess; otherwise the
 * move must match the solution.
 */
export function judgeMove(puzzle: Puzzle, fenBefore: string, step: number, uci: string): MoveVerdict {
  const expected = puzzle.moves[step];
  const pos = tryPositionFromFen(fenBefore);
  if (!pos || !expected) return 'wrong';
  const move = legalMoveFromUci(pos, uci);
  if (!move) return 'wrong';
  const played = standardUci(pos, move);
  const after = pos.clone();
  after.play(move);
  const isLast = step >= puzzle.moves.length - 1;
  if (after.isCheckmate()) return 'complete';
  const alternatives = step === 1 ? (puzzle.accept ?? []) : [];
  if (played !== expected && !alternatives.includes(played)) return 'wrong';
  // An accepted alternative leaves the stored line, so the puzzle ends there.
  if (played !== expected) return 'complete';
  return isLast ? 'complete' : 'correct';
}

/** The side the solver plays (opposite of the side to move in the stored FEN). */
export function solverColor(puzzle: Puzzle): 'white' | 'black' {
  return puzzle.fen.split(' ')[1] === 'w' ? 'black' : 'white';
}

// ---------- Statistics ----------

export interface Attempt {
  puzzleId: string;
  at: number;
  puzzleRating: number;
  themes: string[];
  solved: boolean;
  /** A hint was used or the solution was revealed. */
  assisted: boolean;
  timeMs: number;
  ratingAfter?: number;
  rated: boolean;
  /** Why the move went wrong in the game, in the player's own words, when they said. */
  because?: Because;
}

/** Moves and clocks can't show this, so the review asks (and it can be skipped). */
export type Because = 'unseen' | 'misjudged' | 'time' | 'guessed';
export const BECAUSE: readonly { id: Because; label: string }[] = [
  { id: 'unseen', label: "Didn't see it" },
  { id: 'misjudged', label: 'Misjudged it' },
  { id: 'time', label: 'Short of time' },
  { id: 'guessed', label: 'Guessed' },
];

export interface ThemeStat {
  theme: string;
  attempts: number;
  solved: number;
  successRate: number;
  /** Average rating of puzzles solved in this theme. */
  avgSolvedRating?: number;
  /** Elo-style performance: average puzzle rating + 400·(wins − losses)/n. */
  performance: number;
  avgTimeMs: number;
}

export interface TrainerStats {
  attempts: number;
  solved: number;
  successRate: number;
  avgSolvedRating?: number;
  avgTimeMs: number;
  performance?: number;
  bestStreak: number;
  currentStreak: number;
  themes: ThemeStat[];
  strengths: ThemeStat[];
  weaknesses: ThemeStat[];
  /** Ratings over time for the chart (rated attempts only). */
  ratingHistory: { at: number; rating: number }[];
}

export const MIN_THEME_ATTEMPTS = 6;

function performance(xs: readonly Attempt[]): number {
  const avg = xs.reduce((a, x) => a + x.puzzleRating, 0) / xs.length;
  const wins = xs.filter((x) => x.solved).length;
  return Math.round(avg + (400 * (wins - (xs.length - wins))) / xs.length);
}

export function computeStats(attempts: readonly Attempt[]): TrainerStats {
  const sorted = [...attempts].sort((a, b) => a.at - b.at);
  const solved = sorted.filter((a) => a.solved);
  let best = 0;
  let cur = 0;
  for (const a of sorted) {
    cur = a.solved ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  const byTheme = new Map<string, Attempt[]>();
  for (const a of sorted) {
    for (const t of a.themes) {
      if (!SKILL_GROUPS.has(themeGroup(t) ?? 'Origin')) continue;
      byTheme.set(t, [...(byTheme.get(t) ?? []), a]);
    }
  }
  const themes: ThemeStat[] = [...byTheme.entries()]
    .map(([theme, xs]) => {
      const s = xs.filter((x) => x.solved);
      return {
        theme,
        attempts: xs.length,
        solved: s.length,
        successRate: s.length / xs.length,
        avgSolvedRating: s.length ? Math.round(s.reduce((a, x) => a + x.puzzleRating, 0) / s.length) : undefined,
        performance: performance(xs),
        avgTimeMs: xs.reduce((a, x) => a + x.timeMs, 0) / xs.length,
      };
    })
    .sort((a, b) => b.attempts - a.attempts);
  const overall = sorted.length ? performance(sorted) : undefined;
  const eligible = themes.filter((t) => t.attempts >= MIN_THEME_ATTEMPTS && !['mate', 'middlegame', 'endgame', 'opening'].includes(t.theme));
  const byPerf = [...eligible].sort((a, b) => b.performance - a.performance);
  return {
    attempts: sorted.length,
    solved: solved.length,
    successRate: sorted.length ? solved.length / sorted.length : 0,
    avgSolvedRating: solved.length ? Math.round(solved.reduce((a, x) => a + x.puzzleRating, 0) / solved.length) : undefined,
    avgTimeMs: sorted.length ? sorted.reduce((a, x) => a + x.timeMs, 0) / sorted.length : 0,
    performance: overall,
    bestStreak: best,
    currentStreak: cur,
    themes,
    strengths: overall === undefined ? [] : byPerf.filter((t) => t.performance > overall).slice(0, 3),
    weaknesses: overall === undefined ? [] : byPerf.filter((t) => t.performance < overall).reverse().slice(0, 3),
    ratingHistory: sorted.filter((a) => a.rated && a.ratingAfter !== undefined).map((a) => ({ at: a.at, rating: a.ratingAfter! })),
  };
}

// ---------- Review schedule for missed puzzles ----------

/** Days until the next review after each consecutive correct review. */
export const REVIEW_STEPS_DAYS = [1, 3, 7, 14, 30];

export interface ReviewItem {
  puzzleId: string;
  step: number;
  dueAt: number;
}

/** Next schedule after reviewing a missed puzzle; undefined means it graduates (no more reviews). */
export function nextReview(item: ReviewItem | undefined, puzzleId: string, solved: boolean, now = Date.now()): ReviewItem | undefined {
  const DAY = 86_400_000;
  if (!solved) return { puzzleId, step: 0, dueAt: now + REVIEW_STEPS_DAYS[0]! * DAY };
  if (!item) return undefined;
  const step = item.step + 1;
  if (step >= REVIEW_STEPS_DAYS.length) return undefined;
  return { puzzleId, step, dueAt: now + REVIEW_STEPS_DAYS[step]! * DAY };
}
