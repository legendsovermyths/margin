import type { NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

export type RootStackParams = {
  Tabs: NavigatorScreenParams<TabParams> | undefined;
  /** A game's review; analysis starts when the game has none yet. */
  /** `retry` opens straight into retrying your mistakes. */
  Review: { gameId: string; ply?: number; retry?: boolean };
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
  /** Puzzle rating, strengths and weak spots. */
  PuzzleProgress: undefined;
};

export type TabParams = {
  Games: undefined;
  /** `practice` (a new value each time) opens Practice rather than today's training. */
  Tactics: { practice: number } | undefined;
  /** Opens a game on the board at a ply, with an optional line tried from there (played up to `at`). */
  Analysis: { gameId: string; ply?: number; line?: string[]; at?: number } | undefined;
  Settings: undefined;
};

export type ReviewProps = NativeStackScreenProps<RootStackParams, 'Review'>;
export type SummaryProps = NativeStackScreenProps<RootStackParams, 'Summary'>;
