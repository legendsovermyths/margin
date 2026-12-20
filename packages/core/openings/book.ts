import data from './openings.json';

export interface OpeningInfo {
  eco: string;
  name: string;
}

interface BookData {
  names: [string, string][];
  positions: Record<string, number>;
}

const book = data as unknown as BookData;

/** True when the position (by fenKey) occurs on a named line in the openings dataset. */
export function isBookPosition(fenKey: string): boolean {
  return fenKey in book.positions;
}

/** The opening name for exactly this position, if the dataset names it. */
export function openingAt(fenKey: string): OpeningInfo | undefined {
  const i = book.positions[fenKey];
  if (i === undefined || i < 0) return undefined;
  const n = book.names[i];
  return n ? { eco: n[0], name: n[1] } : undefined;
}

export interface OpeningResult {
  opening?: OpeningInfo;
  /** Ply index of the last book move, -1 when the first move already left book. */
  lastBookPly: number;
  /** Per ply: the position after the move is book and no earlier move left book. */
  inBook: boolean[];
}

/** Walk the game's positions after each ply; the game can't re-enter book once it leaves. */
export function detectOpening(fenKeysAfter: readonly string[], initialIsStandard = true): OpeningResult {
  const inBook: boolean[] = [];
  let still = initialIsStandard;
  let opening: OpeningInfo | undefined;
  let lastBookPly = -1;
  fenKeysAfter.forEach((k, i) => {
    still = still && isBookPosition(k);
    inBook.push(still);
    if (still) {
      lastBookPly = i;
      opening = openingAt(k) ?? opening;
    }
  });
  // Name transpositions that leave the book via a named position later on.
  if (!opening && initialIsStandard) {
    for (const k of fenKeysAfter.slice(0, 30)) opening = openingAt(k) ?? opening;
  }
  return { opening, lastBookPly, inBook };
}
