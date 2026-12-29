import type { TimeClass } from '@margin/core/types';
import type { NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

export type RootStackParams = {
  Tabs: NavigatorScreenParams<TabParams> | undefined;
  /** A game's review; analysis starts when the game has none yet. */
  /** `retry` opens straight into retrying your mistakes. */
  /** `retry` and `guide` go straight into the mistakes, or the guided moments. */
  Review: { gameId: string; ply?: number; retry?: boolean; guide?: boolean };
  /** A game's summary: the result, both accuracies, the evaluation line and where it turned. */
  Summary: { gameId: string };
  Import: undefined;
  /** The analysis board's studies. */
  Studies: undefined;
  /** Set up a position on the analysis board. */
  BoardEditor: undefined;
  /** Paste a FEN or PGN into the analysis board. */
  LoadPosition: undefined;
  /** The note on a move of the analysis board. */
  MoveNote: { path: string[] };
  /** What the analysis board shows. */
  BoardView: undefined;
  /** Engine lines, the opening explorer and the tablebase, in a sheet over the analysis board. */
  AnalysisPanels: { panel?: 'engine' | 'explorer' | 'tablebase' } | undefined;
  /** What the tactics trainer serves: mode, level, themes, rated. */
  TrainingSetup: undefined;
  /** Puzzle rating and blind spots. */
  PuzzleProgress: undefined;
  /** What keeps coming back across your reviewed games. */
  Patterns: undefined;
  /** Your style, compared with players at your level. */
  HowYouPlay: { timeClass?: TimeClass } | undefined;
  /** Your results, split every way. */
  Stats: { timeClass?: TimeClass } | undefined;
  Milestones: undefined;
  Settings: undefined;
};

export type TabParams = {
  Games: undefined;
  /** `practice` (a new value each time) opens Practice rather than today's training. */
  Tactics: { practice: number } | undefined;
  /** Opens a game on the board at a ply, with an optional line tried from there (played up to `at`), or to play on against Stockfish. */
  Analysis: { gameId: string; ply?: number; line?: string[]; at?: number; playOn?: { elo: number | null } } | undefined;
  You: undefined;
};

export type ReviewProps = NativeStackScreenProps<RootStackParams, 'Review'>;
export type SummaryProps = NativeStackScreenProps<RootStackParams, 'Summary'>;
