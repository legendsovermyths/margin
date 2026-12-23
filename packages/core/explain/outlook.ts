import type { Chess } from 'chessops/chess';
import type { Color as CColor } from 'chessops/types';
import { isCaptureMove } from '../chess/line';
import { pvPositions } from '../chess/position';
import { pointsOf, type PointKind } from '../positional/points';
import type { Lines } from './agree';

/**
 * What a quiet mistake changes further on. The engine's lines after the move
 * and after the better one are played out, and the calm positions a few moves
 * later compared. A difference counts only when it is there in every search
 * after one of the moves and in no search after the other, and the position as
 * a whole is worse too. Measured on the tuning games, that is about three
 * times as common after a mistake as after a good move.
 */
export interface Outlook {
  kind: PointKind;
  /** The move played brings it about, for the other side. Otherwise the better move would have, for the mover. */
  gives: boolean;
}

/** Plies of a line that are looked at. */
const FROM = 4;
const TO = 8;
const PRESENT = 0.6;
const ABSENT = 0.2;
/** The least a point counts, and the least the whole position must differ, in pawns. */
const MIN_WEIGHT = 0.25;
const MIN_TOTAL = 0.2;

/** A piece that's briefly unprotected is tactics, which have their own reasons. Development evens out within a few moves. */
const UNSURE = new Set<PointKind>(['unprotected', 'development']);

interface Ahead {
  /** How often each side's points are there, and how much they count when they are. */
  seen: Map<string, { share: number; weight: number }>;
  /** Everything but material, for White. */
  total: number;
}

export function ahead(fen: string, line: readonly string[]): Ahead | undefined {
  const ps = pvPositions(fen, line, TO + 1);
  const seen = new Map<string, { share: number; weight: number }>();
  let n = 0;
  let total = 0;
  for (let j = FROM; j <= Math.min(TO, ps.length - 1); j++) {
    const pos = ps[j]! as Chess;
    if (line[j] && isCaptureMove(pos, line[j]!)) continue;
    const p = pointsOf(pos);
    if (!p) continue;
    n++;
    total += p.total;
    const here = new Set<string>();
    for (const x of p.points) {
      const key = `${x.side}:${x.kind}`;
      if (x.weight < MIN_WEIGHT || here.has(key)) continue;
      here.add(key);
      const s = seen.get(key) ?? { share: 0, weight: 0 };
      seen.set(key, { share: s.share + 1, weight: s.weight + x.weight });
    }
  }
  if (!n) return undefined;
  for (const [k, s] of seen) seen.set(k, { share: s.share / n, weight: s.weight / s.share });
  return { seen, total: total / n };
}

/** `played` and `best` start with the move itself; each needs at least two searches. */
export function outlook(fen: string, me: CColor, played: Lines, best: Lines): Outlook | undefined {
  if (played.length < 2 || best.length < 2) return undefined;
  const [p, b] = [played, best].map((ls) => ls.map((l) => ahead(fen, l)));
  if (![...p!, ...b!].every((x): x is Ahead => !!x)) return undefined;
  const [P, B] = [p as Ahead[], b as Ahead[]];
  const sign = me === 'white' ? 1 : -1;
  if (Math.min(...B.map((x) => sign * x.total)) - Math.max(...P.map((x) => sign * x.total)) < MIN_TOTAL) return undefined;

  let found: (Outlook & { weight: number }) | undefined;
  for (const [side, there, notThere] of [[me === 'white' ? 'black' : 'white', P, B], [me, B, P]] as const) {
    for (const [key, s] of there[0]!.seen) {
      const [who, kind] = key.split(':') as [CColor, PointKind];
      if (who !== side || UNSURE.has(kind)) continue;
      if (!there.every((x) => (x.seen.get(key)?.share ?? 0) >= PRESENT) || !notThere.every((x) => (x.seen.get(key)?.share ?? 0) <= ABSENT)) continue;
      const gives = there === P;
      // What the move brings about comes before what it misses.
      if (!found || (gives && !found.gives) || (gives === found.gives && s.weight > found.weight)) found = { kind, gives, weight: s.weight };
    }
  }
  return found && { kind: found.kind, gives: found.gives };
}
