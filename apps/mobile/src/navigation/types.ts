import type { NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

export type RootStackParams = {
  Tabs: NavigatorScreenParams<TabParams> | undefined;
  /** A game's review; analysis starts when the game has none yet. */
  Review: { gameId: string; ply?: number };
  /** A reviewed game's report; `ply` is where the review stood, for the graph's cursor. */
  Report: { gameId: string; ply?: number };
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
  /** What the tactics trainer serves: source, level, themes, rated. */
  TrainingSetup: undefined;
};

export type TabParams = {
  Games: undefined;
  Tactics: undefined;
  /** Opens a game on the board at a ply, with an optional line tried from there (played up to `at`). */
  Analysis: { gameId: string; ply?: number; line?: string[]; at?: number } | undefined;
  Settings: undefined;
};

export type ReviewProps = NativeStackScreenProps<RootStackParams, 'Review'>;
export type ReportProps = NativeStackScreenProps<RootStackParams, 'Report'>;
