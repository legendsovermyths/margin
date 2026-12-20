import { z } from 'zod';
import type { Puzzle } from '@margin/core/trainer/puzzles';
import type {
  EngineLine,
  ChessComGame,
  EngineEval,
  EngineStatus,
  Settings,
  TablebaseResult,
} from '@margin/core/types';

export { IPC } from './channels';

// ---- request schemas (validated in main) ----

const fenString = z.string().min(10).max(120);

export const AnalyseJobSchema = z.object({
  jobId: z.string().min(1).max(64),
  positions: z.array(z.object({ fenKey: z.string().max(120), fen: fenString })).max(2000),
  limits: z.object({
    nodes: z.number().int().positive().max(1_000_000_000).optional(),
    depth: z.number().int().positive().max(99).optional(),
    movetimeMs: z.number().int().positive().max(600_000).optional(),
  }),
  multipv: z.number().int().min(1).max(5),
});
export type AnalyseJob = z.infer<typeof AnalyseJobSchema>;

export const LiveRequestSchema = z.object({
  id: z.string().min(1).max(64),
  fen: fenString,
  multipv: z.number().int().min(1).max(5),
  maxDepth: z.number().int().min(1).max(99).optional(),
});
export type LiveRequest = z.infer<typeof LiveRequestSchema>;

export const PlayRequestSchema = z.object({
  fen: fenString,
  /** UCI_Elo between 1320 and 3190, or null for full strength. */
  elo: z.number().int().min(1320).max(3190).nullable(),
  movetimeMs: z.number().int().min(50).max(10_000),
});
export type PlayRequest = z.infer<typeof PlayRequestSchema>;

export const ExplorerRequestSchema = z.object({
  db: z.enum(['masters', 'lichess']),
  fen: fenString,
  speeds: z.array(z.enum(['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence'])).optional(),
  ratings: z.array(z.number().int()).optional(),
});
export type ExplorerRequest = z.infer<typeof ExplorerRequestSchema>;

export interface ExplorerMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating?: number;
  opening?: { eco: string; name: string };
}

export interface ExplorerResult {
  white: number;
  draws: number;
  black: number;
  moves: ExplorerMove[];
  topGames: { id: string; white: string; black: string; whiteRating?: number; blackRating?: number; year?: number; winner?: 'white' | 'black' | null; uci: string }[];
  opening?: { eco: string; name: string };
}

export type ExplorerResponse = { status: 'ok'; result: ExplorerResult } | { status: 'needs-token' } | { status: 'error'; message: string };

export interface LiveEvent {
  id: string;
  fen: string;
  depth: number;
  nodes?: number;
  nps?: number;
  lines: EngineLine[];
  terminal?: 'checkmate' | 'stalemate' | 'insufficient';
  /** The search stopped (by request, depth cap, or terminal position). */
  done: boolean;
}

export const PuzzleQuerySchema = z.object({
  themes: z.array(z.string().max(40)).max(100),
  minRating: z.number().int().min(0).max(4000),
  maxRating: z.number().int().min(0).max(4000),
  exclude: z.array(z.string().max(12)).max(5000).optional(),
});
export type PuzzleQuery = z.infer<typeof PuzzleQuerySchema>;

export interface PuzzleBankInfo {
  count: number;
  minRating: number;
  maxRating: number;
  themes: { id: string; count: number }[];
}

export const UsernameSchema = z
  .string()
  .trim()
  .min(2)
  .max(50)
  .regex(/^[A-Za-z0-9_-]+$/, 'Usernames contain only letters, digits, - and _');

export const ArchiveUrlSchema = z
  .string()
  .regex(/^https:\/\/api\.chess\.com\/pub\/player\/[A-Za-z0-9_-]+\/games\/\d{4}\/\d{2}$/);

export const MonthRequestSchema = z.object({ url: ArchiveUrlSchema, etag: z.string().max(200).optional() });
export type MonthRequest = z.infer<typeof MonthRequestSchema>;

export const SettingsPatchSchema = z
  .object({
    enginePreset: z.enum(['fast', 'balanced', 'deep']),
    engineThreads: z.number().int().min(1).max(256),
    engineHashMb: z.number().int().min(16).max(8192),
    theme: z.enum(['study', 'paper']),
    boardTheme: z.enum(['green', 'brown', 'slate', 'ice', 'walnut', 'coral', 'purple', 'grey', 'sand', 'olive']),
    pieceSet: z.enum(['margin', 'margin-soft', 'cburnett', 'staunty', 'merida', 'california', 'cardinal', 'maestro', 'chessnut', 'fantasy', 'spatial', 'celtic', 'tatiana', 'fresca', 'gioco', 'cooke', 'mpchess', 'icpieces']),
    sound: z.boolean(),
    ratingAware: z.boolean(),
    coachPersona: z.enum(['warm', 'wit', 'strict', 'commentator', 'off']),
    chesscomUsername: z.string().max(50).optional(),
    llm: z
      .object({
        enabled: z.boolean(),
        provider: z.enum(['vertex', 'gemini']),
        model: z.string().min(1).max(100),
      })
      .partial(),
  })
  .partial();
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

export const SaveFileSchema = z.object({
  defaultName: z.string().max(200),
  content: z.string().max(20_000_000),
  filters: z.array(z.object({ name: z.string(), extensions: z.array(z.string()) })).optional(),
});
export type SaveFileRequest = z.infer<typeof SaveFileSchema>;

// The LLM request carries the deterministic fact set and the template text.
// Main re-derives the allowed vocabulary from the facts and validates the output itself.
export const RephraseSchema = z.object({
  facts: z.record(z.unknown()),
  template: z.string().max(2000),
});
export type RephraseRequest = z.infer<typeof RephraseSchema>;

// The coach request carries the game's fact sheet; main validates the output against it.
export const CoachRequestSchema = z.object({ facts: z.record(z.unknown()) });
export type CoachRequest = z.infer<typeof CoachRequestSchema>;

// Every move's bubble sentence with its facts; main validates each rewrite against them.
export const CoachBubblesRequestSchema = z.object({
  items: z
    .array(z.object({ ply: z.number().int().min(0), perspective: z.enum(['you', 'opponent', 'neutral']), sentence: z.string().max(400), facts: z.record(z.unknown()) }))
    .max(600),
});
export type CoachBubblesRequest = z.infer<typeof CoachBubblesRequestSchema>;
export type CoachBubblesResponse = { status: 'ok'; bubbles: Record<number, string>; rejected: number } | { status: 'error'; message: string } | { status: 'disabled' };

// ---- responses / events ----

export interface EngineResultEvent {
  jobId: string;
  index: number;
  fenKey: string;
  eval: EngineEval;
}

export interface EngineProgressEvent {
  jobId: string;
  done: number;
  total: number;
  nps?: number;
}

export interface EngineJobDoneEvent {
  jobId: string;
  status: 'done' | 'cancelled' | 'error';
  message?: string;
}

export type MonthResponse =
  | { status: 'ok'; games: ChessComGame[]; etag?: string }
  | { status: 'not-modified' }
  | { status: 'error'; message: string };

export type ArchivesResponse = { status: 'ok'; urls: string[] } | { status: 'error'; message: string };

export type RephraseResponse =
  | { status: 'ok'; text: string; model: string }
  | { status: 'rejected'; reason: string }
  | { status: 'error'; message: string }
  | { status: 'disabled' };

export type CoachResponse =
  | { status: 'ok'; persona: string; model: string; story: { ref: string; text: string }[]; storySource: 'coach' | 'template'; moments: Record<number, { text: string; principle?: string }>; rejected: number }
  | { status: 'error'; message: string }
  | { status: 'disabled' };

export interface AppInfo {
  version: string;
  platform: string;
  cpus: number;
  userData: string;
}

export type Unsubscribe = () => void;

/** The API exposed on `window.margin` by the preload script. */
export interface MarginApi {
  engine: {
    status(): Promise<EngineStatus>;
    detect(): Promise<EngineStatus>;
    setBinary(path: string): Promise<EngineStatus>;
    pickBinary(): Promise<EngineStatus | null>;
    analyse(job: AnalyseJob): Promise<void>;
    cancel(jobId: string): Promise<void>;
    onResult(cb: (e: EngineResultEvent) => void): Unsubscribe;
    onProgress(cb: (e: EngineProgressEvent) => void): Unsubscribe;
    onJobDone(cb: (e: EngineJobDoneEvent) => void): Unsubscribe;
    /** Infinite analysis of one position; results stream through onLive until stopped or replaced. */
    liveStart(req: LiveRequest): Promise<void>;
    liveStop(): Promise<void>;
    onLive(cb: (e: LiveEvent) => void): Unsubscribe;
    /** A move for the practice opponent. */
    play(req: PlayRequest): Promise<string | null>;
  };
  explorer: {
    query(req: ExplorerRequest): Promise<ExplorerResponse>;
  };
  tactics: {
    info(): Promise<PuzzleBankInfo>;
    next(q: PuzzleQuery): Promise<Puzzle | null>;
    count(q: PuzzleQuery): Promise<number>;
  };
  chesscom: {
    archives(username: string): Promise<ArchivesResponse>;
    month(req: MonthRequest): Promise<MonthResponse>;
  };
  tablebase: {
    probe(fen: string): Promise<TablebaseResult | null>;
  };
  llm: {
    rephrase(req: RephraseRequest): Promise<RephraseResponse>;
    /** Game story and key-moment comments in the chosen persona, validated against the facts. */
    coach(req: CoachRequest): Promise<CoachResponse>;
    /** Every move's bubble sentence reworded in the coach's voice, each validated against its facts. */
    coachBubbles(req: CoachBubblesRequest): Promise<CoachBubblesResponse>;
    /** Run a sample explanation through the configured model and the validator. */
    test(): Promise<RephraseResponse & { template?: string }>;
  };
  settings: {
    get(): Promise<Settings>;
    set(patch: SettingsPatch): Promise<Settings>;
    /** Store (or with null, remove) the credential for the selected provider: an API key or a service-account JSON. */
    setApiKey(key: string | null): Promise<Settings>;
    /** Pick a service-account JSON file and store it for Vertex AI. */
    importCredentialFile(): Promise<Settings | null>;
    /** Personal Lichess API token for the Lichess-players opening explorer (null removes it). */
    setLichessToken(token: string | null): Promise<Settings>;
  };
  app: {
    info(): Promise<AppInfo>;
    openExternal(url: string): Promise<void>;
    saveFile(req: SaveFileRequest): Promise<{ saved: boolean; path?: string }>;
  };
  /** Sign-in plumbing for cloud sync; the session itself lives in the main process, encrypted. */
  auth: {
    storage: {
      get(key: string): Promise<string | null>;
      set(key: string, value: string): Promise<void>;
      remove(key: string): Promise<void>;
    };
    /** Open the provider's sign-in page in the browser. */
    openSignIn(url: string): Promise<void>;
    /** margin://auth/callback links handed back by the browser. */
    onCallback(cb: (url: string) => void): () => void;
    /** A callback that arrived before the app was ready, if any. */
    pendingCallback(): Promise<string | null>;
  };
}
