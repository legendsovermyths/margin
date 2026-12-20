import type { NativeStackScreenProps } from '@react-navigation/native-stack';

export type RootStackParams = {
  Tabs: undefined;
  /** A game's review; analysis starts when the game has none yet. */
  Review: { gameId: string; ply?: number };
  Import: undefined;
};

export type TabParams = {
  Games: undefined;
  Tactics: undefined;
  Analysis: undefined;
  Settings: undefined;
};

export type ReviewProps = NativeStackScreenProps<RootStackParams, 'Review'>;
