/** A request for puzzles: any of `themes` (or all puzzles when empty) within an inclusive rating range. */
export interface PuzzleQuery {
  themes: string[];
  minRating: number;
  maxRating: number;
  /** Puzzle ids to avoid (recently played); served anyway only when every match is excluded. */
  exclude?: string[];
}

export interface PuzzleBankInfo {
  count: number;
  minRating: number;
  maxRating: number;
  themes: { id: string; count: number }[];
}
