import type { HumanQuery } from '@margin/core/human/run';
import { z } from 'zod';
import type { Puzzle } from '@margin/core/trainer/puzzles';
import type { AnalyseJob, EngineJobDoneEvent, EngineProgressEvent, EngineResultEvent, LiveEvent, LiveRequest, PlayRequest } from '@margin/core/engine/types';
import type { PuzzleBankInfo, PuzzleQuery } from '@margin/app/puzzles/types';
import type { RecapFacts } from '@margin/core/recap/recap';
import type { ArchivesResponse, MonthRequest, ExplorerRequest, ExplorerResponse, MonthResponse } from '@margin/core/net/types';
import type {
  EngineStatus,
  Settings,
  TablebaseResult,
} from '@margin/core/types';

export { IPC } from './channels';
export type { AnalyseJob, EngineJobDoneEvent, EngineProgressEvent, EngineResultEvent, LiveEvent, LiveRequest, PlayRequest } from '@margin/core/engine/types';
export type { PuzzleBankInfo, PuzzleQuery } from '@margin/app/puzzles/types';
export type { MonthRequest } from '@margin/core/net/types';
export type { ArchivesResponse, ExplorerMove, ExplorerRequest, ExplorerResponse, ExplorerResult, MonthResponse } from '@margin/core/net/types';

/** Compile-time check that a schema accepts exactly the shape the core expects. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;

// ---- request schemas (validated in main) ----

const fenString = z.string().min(10).max(120);

/** "fen <fen> moves <uci>…": passed to the engine as it is, so nothing else may get through. */
const positionArgs = z
  .string()
  .max(6000)
  .regex(/^fen [\w/ -]+ moves( [a-h][1-8][a-h][1-8][qrbn]?)+$/);

export const AnalyseJobSchema = z.object({
  jobId: z.string().min(1).max(64),
  positions: z
    .array(
      z.object({
        fenKey: z.string().max(200),
        fen: fenString,
        position: positionArgs.optional(),
        only: z.array(z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/)).max(8).optional(),
        drawn: z.enum(['repetition', 'fifty-moves']).optional(),
      }),
    )
    .max(2000),
  limits: z.object({
    nodes: z.number().int().positive().max(1_000_000_000).optional(),
    depth: z.number().int().positive().max(99).optional(),
    movetimeMs: z.number().int().positive().max(600_000).optional(),
  }),
  multipv: z.number().int().min(1).max(5),
  quick: z.boolean().optional(),
});
export type AnalyseJobSchemaMatches = Assert<Same<z.infer<typeof AnalyseJobSchema>, AnalyseJob>>;

export const LiveRequestSchema = z.object({
  id: z.string().min(1).max(64),
  fen: fenString,
  multipv: z.number().int().min(1).max(5),
  maxDepth: z.number().int().min(1).max(99).optional(),
});
export type LiveRequestSchemaMatches = Assert<Same<z.infer<typeof LiveRequestSchema>, LiveRequest>>;

export const PlayRequestSchema = z.object({
  fen: fenString,
  /** UCI_Elo between 1320 and 3190, or null for full strength. */
  elo: z.number().int().min(1320).max(3190).nullable(),
  movetimeMs: z.number().int().min(50).max(10_000),
});
export type PlayRequestSchemaMatches = Assert<Same<z.infer<typeof PlayRequestSchema>, PlayRequest>>;

export const ExplorerRequestSchema = z.object({
  db: z.enum(['masters', 'lichess']),
  fen: fenString,
  speeds: z.array(z.enum(['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence'])).optional(),
  ratings: z.array(z.number().int()).optional(),
});
export type ExplorerRequestSchemaMatches = Assert<Same<z.infer<typeof ExplorerRequestSchema>, ExplorerRequest>>;



export const PuzzleQuerySchema = z.object({
  themes: z.array(z.string().max(40)).max(100),
  minRating: z.number().int().min(0).max(4000),
  maxRating: z.number().int().min(0).max(4000),
  exclude: z.array(z.string().max(12)).max(5000).optional(),
});
export type PuzzleQuerySchemaMatches = Assert<Same<z.infer<typeof PuzzleQuerySchema>, PuzzleQuery>>;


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
export type MonthRequestSchemaMatches = Assert<Same<z.infer<typeof MonthRequestSchema>, MonthRequest>>;

export const HumanQueriesSchema = z.array(z.object({ fen: fenString, self: z.number().min(0).max(4000), opponent: z.number().min(0).max(4000) })).max(1200);
export type HumanQueriesSchemaMatches = Assert<Same<z.infer<typeof HumanQueriesSchema>, HumanQuery[]>>;

export const SettingsPatchSchema = z
  .object({
    enginePreset: z.enum(['fast', 'balanced', 'deep']),
    engineThreads: z.number().int().min(1).max(256),
    engineHashMb: z.number().int().min(16).max(8192),
    theme: z.enum(['study', 'paper']),
    boardTheme: z.enum(['green', 'brown', 'slate', 'ice', 'walnut', 'coral', 'purple', 'grey', 'sand', 'olive']),
    pieceSet: z.enum(['margin', 'margin-soft', 'cburnett', 'staunty', 'merida', 'california', 'cardinal', 'maestro', 'chessnut', 'fantasy', 'spatial', 'celtic', 'tatiana', 'fresca', 'gioco', 'cooke', 'mpchess', 'icpieces']),
    sound: z.boolean(),
    tryFirst: z.boolean(),
    stopAt: z.enum(['key', 'mistakes', 'all']),
    notes: z.enum(['full', 'short']),
    readAloud: z.boolean(),
    level: z.union([z.literal('auto'), z.literal('strict'), z.number().int().min(100).max(3500)]),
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

/** At most 20 MB of PNG. */
export const PngSchema = z.instanceof(Uint8Array).refine((b) => b.length < 20_000_000 && b[0] === 0x89 && b[1] === 0x50, 'Not a PNG');

export const SaveFileSchema = z.object({
  defaultName: z.string().max(200),
  content: z.string().max(20_000_000),
  filters: z.array(z.object({ name: z.string(), extensions: z.array(z.string()) })).optional(),
});
export type SaveFileRequest = z.infer<typeof SaveFileSchema>;

// The facts of a game's recap; main asks the model to word them and checks what comes back.
const side = z.enum(['w', 'b']);
const who = z.enum(['you', 'your opponent', 'White', 'Black']);
export const RecapFactsSchema = z.object({
  white: who,
  black: who,
  winner: side.optional(),
  end: z.enum(['checkmate', 'resignation', 'time', 'abandoned', 'stalemate', 'repetition', 'agreement', 'draw', 'other']),
  stood: z.enum(['level', 'worse']).optional(),
  opening: z.enum(['level', 'w', 'b']).optional(),
  swings: z.enum(['some', 'many']).optional(),
  led: z.array(side).max(2),
  comeback: z.literal(true).optional(),
  turn: z
    .object({
      phase: z.enum(['opening', 'middlegame', 'endgame']),
      slip: z.literal(true).optional(),
      lost: z.enum(['pawn', 'knight', 'bishop', 'rook', 'queen']).optional(),
      mate: z.literal(true).optional(),
      held: z.literal(true).optional(),
    })
    .optional(),
  letGo: side.optional(),
});
export type RecapFactsSchemaMatches = Assert<Same<z.infer<typeof RecapFactsSchema>, RecapFacts>>;

// ---- responses / events ----

export type RecapResponse =
  | { status: 'ok'; text: string; model: string }
  /** The model answered twice, and neither text could be confirmed. */
  | { status: 'rejected'; reason: string }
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
  human: {
    /** How likely players of the given ratings (Lichess scale) are to play each legal move. */
    moves(items: HumanQuery[]): Promise<Record<string, number>[]>;
  };
  tablebase: {
    probe(fen: string): Promise<TablebaseResult | null>;
  };
  llm: {
    /** Word a game's recap naturally; only text the checker confirms comes back. */
    recap(facts: RecapFacts): Promise<RecapResponse>;
    /** The same with a sample game, whether or not the model is switched on. */
    test(): Promise<RecapResponse>;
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
    /** Put a picture on the clipboard. */
    copyImage(png: Uint8Array): Promise<void>;
  };
  /** Sign-in plumbing for cloud sync; the session itself lives in the main process, encrypted. */
  auth: {
    storage: {
      get(key: string): Promise<string | null>;
      set(key: string, value: string): Promise<void>;
      remove(key: string): Promise<void>;
    };
  };
}
