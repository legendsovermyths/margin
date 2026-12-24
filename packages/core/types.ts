// Domain types shared by main, preload, renderer and core.
import type { Level } from './level/rating';

export type Color = 'w' | 'b';

export type MoveClass =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder'
  | 'forced';

export const MOVE_CLASSES: readonly MoveClass[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
  'forced',
];

export type GameSource = 'chesscom' | 'pgn';
export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily' | 'unknown';
export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export interface TimeControl {
  /** Base time in seconds (0 when unknown). */
  baseSec: number;
  /** Increment in seconds. */
  incSec: number;
  /** Correspondence / daily: seconds per move. */
  dailySec?: number;
  raw: string;
}

export interface PlayerInfo {
  name: string;
  rating?: number;
}

export interface Game {
  id: string;
  source: GameSource;
  sourceId: string;
  url?: string;
  white: PlayerInfo;
  black: PlayerInfo;
  result: GameResult;
  termination?: string;
  timeControl: TimeControl;
  timeClass: TimeClass;
  /** False for a casual game; unknown for PGN and older imports. */
  rated?: boolean;
  /** epoch ms */
  playedAt: number;
  initialFen: string;
  pgn: string;
  headers: Record<string, string>;
  /** Which side the library owner played, when known. */
  myColor?: Color;
  importedAt: number;
  analysedAt?: number;
  /** Engine preset key used for the latest analysis. */
  analysedWith?: string;
  plyCount: number;
}

export interface Ply {
  gameId: string;
  /** 0-based ply index; ply i is the move played from position i. */
  index: number;
  color: Color;
  moveNumber: number;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  fenKeyBefore: string;
  fenKeyAfter: string;
  clockMs?: number;
  timeSpentMs?: number;
  isCheck: boolean;
  isCapture: boolean;
  isPromotion: boolean;
  isCastle: boolean;
  legalMoveCount: number;
}

export interface EngineLine {
  rank: number;
  /** Centipawns from White's point of view. */
  cpWhite?: number;
  /** Mate in N from White's point of view (positive: White mates). 0 = side to move is mated. */
  mateWhite?: number;
  /** Win/draw/loss permille from White's point of view. */
  wdlWhite?: [number, number, number];
  pvUci: string[];
}

export interface EngineLimits {
  nodes?: number;
  depth?: number;
  movetimeMs?: number;
}

/** Endings the position itself shows. */
export type BoardEnd = 'checkmate' | 'stalemate' | 'insufficient';
/** Draws that depend on the moves before. */
export type DrawnBy = 'repetition' | 'fifty-moves';

export interface EngineEval {
  engine: string;
  version: string;
  limits: EngineLimits;
  multipv: number;
  depth: number;
  seldepth?: number;
  nodes?: number;
  lines: EngineLine[];
  /** Set for synthetic evals of positions where the game is over. */
  terminal?: BoardEnd | DrawnBy;
}

export interface PositionRecord {
  /** The evaluation's cache key (engine/requests.ts evalKey), not just the position. */
  fenKey: string;
  evals: EngineEval[];
}

export interface Annotation<T = unknown> {
  gameId: string;
  passId: string;
  passVersion: number;
  /** -1 for game-scoped data. */
  plyIndex: number;
  data: T;
  createdAt: number;
}

export type EngineState = 'missing' | 'ready' | 'error';

export interface EngineStatus {
  state: EngineState;
  path?: string;
  name?: string;
  version?: string;
  message?: string;
}

export type EnginePreset = 'fast' | 'balanced' | 'deep';

/**
 * Nodes for the quick look at every position, for doubtful moves, and for the
 * duel that has to agree before a move is called an error.
 */
export const ENGINE_PRESETS: Record<EnginePreset, { label: string; quick: number; nodes: number; duel: number }> = {
  fast: { label: 'Fast', quick: 100_000, nodes: 1_000_000, duel: 2_000_000 },
  balanced: { label: 'Balanced', quick: 300_000, nodes: 2_000_000, duel: 2_000_000 },
  deep: { label: 'Deep', quick: 1_000_000, nodes: 8_000_000, duel: 8_000_000 },
};

/** Budget for a single answer while you wait: a threat on the analysis board, why a puzzle works. */
export const INTERACTIVE_NODES = 300_000;

export type LlmProvider = 'vertex' | 'gemini';

export const DEFAULT_LLM_MODEL = 'gemini-4-hydrogen';

export type ThemeName = 'study' | 'paper';
export type BoardTheme = 'green' | 'brown' | 'slate' | 'ice' | 'walnut' | 'coral' | 'purple' | 'grey' | 'sand' | 'olive';
export type PieceSet = 'margin' | 'margin-soft' | 'cburnett' | 'staunty' | 'merida' | 'california' | 'cardinal' | 'maestro' | 'chessnut' | 'fantasy' | 'spatial' | 'celtic' | 'tatiana' | 'fresca' | 'gioco' | 'cooke' | 'mpchess' | 'icpieces';

export type CoachPersonaSetting = 'warm' | 'wit' | 'strict' | 'commentator' | 'off';

/** Which moves Next goes to: the key moments, your own mistakes, or those and your finer points and good finds. */
export type StopAt = 'key' | 'mistakes' | 'all';

export interface Settings {
  enginePath?: string;
  enginePreset: EnginePreset;
  engineThreads: number;
  engineHashMb: number;
  theme: ThemeName;
  boardTheme: BoardTheme;
  pieceSet: PieceSet;
  /** Move sounds in Review and Retry. */
  sound: boolean;
  /** The LLM coach's voice for game stories and key-moment comments; 'off' disables the coach. */
  coachPersona: CoachPersonaSetting;
  /** Whose standard your moves are judged by: your rating in each game, a level you choose, or full strictness. */
  level: Level;
  /** Guided review: play a move at each moment before the answer is shown. */
  tryFirst: boolean;
  /** Which moves Next stops at. */
  stopAt: StopAt;
  /** Explanations with their second lines (how many find it, next time), or only the sentence. */
  notes: 'full' | 'short';
  /** Read each explanation out while stepping through a review. */
  readAloud: boolean;
  /** A Lichess API token is stored (enables the Lichess-players opening explorer). */
  hasLichessToken?: boolean;
  chesscomUsername?: string;
  llm: {
    enabled: boolean;
    /** 'vertex': Gemini on Vertex AI with a service account; 'gemini': Gemini API key. */
    provider: LlmProvider;
    model: string;
    /** A credential for the selected provider is available. */
    hasKey: boolean;
    /** Where the credential comes from. */
    keySource?: 'stored' | 'env';
    /** Google Cloud project of the stored service account (Vertex only). */
    project?: string;
  };

}

export interface ChessComArchiveMonth {
  url: string;
  games: ChessComGame[];
  notModified: boolean;
}

/** Subset of the chess.com Published-Data game object we use. */
export interface ChessComGame {
  url: string;
  uuid?: string;
  pgn?: string;
  time_control: string;
  time_class: string;
  rules: string;
  rated?: boolean;
  end_time: number;
  initial_setup?: string;
  white: { username: string; rating?: number; result?: string };
  black: { username: string; rating?: number; result?: string };
}

export type TablebaseCategory =
  | 'win'
  | 'cursed-win'
  | 'maybe-win'
  | 'draw'
  | 'unknown'
  | 'maybe-loss'
  | 'blessed-loss'
  | 'loss';

export interface TablebaseResult {
  /** From the side to move's perspective. */
  category: TablebaseCategory;
  dtz?: number | null;
  dtm?: number | null;
  checkmate?: boolean;
  stalemate?: boolean;
  bestMoveUci?: string;
  /** Moves with their outcome for the side that plays them (best first). */
  moves?: { uci: string; san: string; category: TablebaseCategory; dtz?: number | null; dtm?: number | null }[];
}
