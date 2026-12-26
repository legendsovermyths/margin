import { tryPositionFromFen, legalMoveFromUci, standardUci } from '../chess/position';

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
  source?: OwnSource;
  /** Nothing to win here: any sound move solves it (a position from your games for "Your move"). */
  quiet?: boolean;
}

/** Where a puzzle from your games comes from. */
export interface OwnSource {
  gameId: string;
  ply: number;
  played: string;
  /** When the game was played, and against whom. */
  playedAt?: number;
  opponent?: string;
  /** Win% the move you played gave away. */
  loss?: number;
  /** The puzzle is what your move allowed: you play your opponent's side of it. */
  allowed?: boolean;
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

/** Themes too broad to help as a hint. */
const VAGUE = new Set(['exposedKing', 'kingsideAttack', 'queensideAttack', 'advancedPawn', 'collinearMove', 'castling', 'mate', 'sacrifice', 'quietMove']);

/** The theme worth naming as a hint: the most specific motif or mate, or undefined when there is none. */
export function hintTheme(p: Pick<Puzzle, 'themes'>): string | undefined {
  const named = p.themes.filter((t) => !VAGUE.has(t));
  return named.find((t) => themeGroup(t) === 'Motifs') ?? named.find((t) => themeGroup(t) === 'Mates');
}

const THEME_BY_ID = new Map(THEMES.map((t) => [t.id, t]));
export const themeLabel = (id: string) => THEME_BY_ID.get(id)?.label ?? id;
export const themeGroup = (id: string): ThemeGroup | undefined => THEME_BY_ID.get(id)?.group;

/** Themes that describe the tactic itself (used for results by theme). */
export const SKILL_GROUPS: ReadonlySet<ThemeGroup> = new Set(['Motifs', 'Mates', 'Endgames', 'Phases']);

// ---------- Rating scales ----------

/**
 * Typical Lichess puzzle rating of players at a chess.com rapid or blitz
 * rating: medians from a published comparison of about 2,800 active players
 * (chessanalysis.co, 2026; the two time controls agree closely). The ends,
 * under 600 and over 2000, are extrapolated. Puzzle ratings run well above
 * game ratings, so a game-rating formula would flatter you. It is one source
 * and individual players vary by ±250, so results are always shown with "≈".
 */
const PUZZLE_BY_CHESSCOM: readonly (readonly [number, number])[] = [
  [100, 910],
  [400, 1180],
  [600, 1363],
  [800, 1569],
  [1000, 1708],
  [1200, 1818],
  [1400, 1920],
  [1600, 2037],
  [1800, 2176],
  [2000, 2246],
  [2400, 2480],
  [3000, 2840],
];

/** Linear between the table's points, and past its ends along the last segment. */
function interpolate(x: number, from: 0 | 1, to: 0 | 1): number {
  const t = PUZZLE_BY_CHESSCOM;
  let i = 1;
  while (i < t.length - 1 && x > t[i]![from]) i++;
  const [a, b] = [t[i - 1]!, t[i]!];
  return Math.round(a[to] + ((x - a[from]) / (b[from] - a[from])) * (b[to] - a[to]));
}

export const chesscomToPuzzle = (cc: number): number => interpolate(cc, 0, 1);
export const puzzleToChesscom = (puzzle: number): number => Math.max(100, interpolate(puzzle, 1, 0));

/** Points below a player's puzzle rating at which they solve `success` (0–1) of puzzles, on the rating scale's own curve. */
export const pointsBelow = (success: number): number => Math.round(400 * Math.log10(success / (1 - success)));

/** Levels and "Match my rating" aim for about 70% solved: hard enough to learn from, not a coin flip. */
const COMFORT = pointsBelow(0.7);

/** Difficulty stays where the puzzle set has plenty to offer, however far a run of misses takes a new rating. */
const EASIEST = 600;
const HARDEST = 2800;
export const withinSet = (rating: number): number => Math.min(HARDEST, Math.max(EASIEST, Math.round(rating)));

/** The puzzle ratings "Match my rating" serves. */
export function matchRange(rating: number): [number, number] {
  const mid = withinSet(rating - COMFORT);
  return [mid - 150, mid + 150];
}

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
  range: [chesscomToPuzzle(lo) - COMFORT, chesscomToPuzzle(hi) - COMFORT],
});

export const LEVELS: Level[] = [
  lv('beginner', 'Beginner', 100, 800),
  lv('novice', 'Novice', 800, 1200),
  lv('intermediate', 'Intermediate', 1200, 1600),
  lv('advanced', 'Advanced', 1600, 2000),
  lv('expert', 'Expert', 2000, 2400),
  // Open at the top, so the hardest puzzles belong to a level too.
  { ...lv('master', 'Master', 2400, 3000), range: [chesscomToPuzzle(2400) - COMFORT, 3300] },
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
  /** The first wrong move (UCI), when the puzzle was missed on a move. */
  wrong?: string;
  /** Set when the puzzle was part of a daily session (see daily.ts). */
  daily?: DailyTag;
  /** Solved under other conditions than a plain puzzle, so it says nothing about your rating or themes. */
  mode?: 'judge' | 'rush' | 'set';
  /** The rush it belongs to (see rush.ts). */
  rush?: RushTag;
  /** The repeated set it belongs to (see sets.ts). */
  set?: SetTag;
}

/** Three or five minutes, or no clock. Every rush ends at the third miss. */
export type RushKind = '3' | '5' | 'open';

export interface RushTag {
  id: string;
  kind: RushKind;
  /** The one theme trained, or none for a mix. */
  theme?: string;
}

export interface SetTag {
  id: string;
  size: number;
  /** From 1. */
  round: number;
}

/** Where you are in a puzzle, so it can be left and picked up at the same move. */
export interface Place {
  puzzleId: string;
  /** Index into its moves of the move to find. */
  step: number;
  /** Something already went wrong, or help was used: its outcome is recorded. */
  failed: boolean;
  /** Time spent on it before. */
  spentMs: number;
}

/** What a puzzle was for in a daily session: a quick win, your own game, the week's focus, another weak spot or the idea of your game again, a position with or without a tactic, defending, a past miss, or the harder one at the end. */
export type DailySlot = 'warmup' | 'game' | 'focus' | 'mix' | 'judge' | 'defend' | 'review' | 'stretch';

export interface DailyTag {
  /** Local date, YYYY-MM-DD. */
  day: string;
  slot: DailySlot;
  /** The week's focus theme. */
  focus: string;
  short?: boolean;
}

/** Moves and clocks can't show this, so the review asks (and it can be skipped). */
export type Because = 'unseen' | 'misjudged' | 'time' | 'guessed';
export const BECAUSE: readonly { id: Because; label: string }[] = [
  { id: 'unseen', label: "Didn't see it" },
  { id: 'misjudged', label: 'Misjudged it' },
  { id: 'time', label: 'Short of time' },
  { id: 'guessed', label: 'Guessed' },
];

/**
 * Attempts that measure skill: puzzles from the set, first time round.
 * Reviews repeat a puzzle you've seen, and puzzles from your games have no
 * real rating (they carry a placeholder), so both would skew the figures. So
 * would a rush, a repeated set, or not being told there is a tactic.
 */
export const measured = <T extends { source: string; mode?: Attempt['mode'] }>(attempts: readonly T[]): T[] => attempts.filter((a) => a.source === 'bank' && !a.mode);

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
  /** Ratings over time for the chart (rated attempts only). */
  ratingHistory: { at: number; rating: number }[];
}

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

/** Stockfish strengths offered when playing a position out, weakest first. */
const OPPONENTS = [1320, 1500, 1800, 2100, 2400, 2700];

/** The strength nearest your own level. */
export function opponentElo(puzzleRating: number): number {
  const level = puzzleToChesscom(puzzleRating);
  return OPPONENTS.reduce((a, b) => (Math.abs(b - level) < Math.abs(a - level) ? b : a));
}
