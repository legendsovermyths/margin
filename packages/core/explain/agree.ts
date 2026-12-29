import type { Color as CColor } from 'chessops/types';
import { lineMaterial } from '../chess/line';
import { combinations } from '../tactics/combinations';
import { setUp, type Motif } from '../tactics/motifs';
import { LINE_PLIES, keptCaptures } from './reasons';

/**
 * Material claims rest on several separate searches of the same move, never
 * one: the review's own line, the duel's, and a check made only for the
 * explanation. A claim uses what the least favourable of them shows.
 */
export type Lines = readonly (readonly string[])[];

/** A line is read at more than one length, so material won and then lost again two moves later isn't "won". */
const LENGTHS = [8, 10];

function nets(fen: string, line: readonly string[]): number[] {
  return LENGTHS.filter((n, i) => i === 0 || line.length > LENGTHS[i - 1]!).map((n) => lineMaterial(fen, line, n).net);
}

/** The least the side to move gains, whichever search is right. */
export function surelyGains(fen: string, lines: Lines): number {
  return Math.min(...lines.flatMap((l) => nets(fen, l)));
}

/** The most it might gain. */
export function atMostGains(fen: string, lines: Lines): number {
  return Math.max(...lines.flatMap((l) => nets(fen, l)));
}

/** Tactics over two moves: the same one has to be there in every search. */
const TWO_MOVES = new Set<Motif['kind']>(['removes-defender', 'deflection', 'attraction', 'interference', 'clearance', 'in-between', 'x-ray', 'trapped', 'en-passant', 'queening', 'sacrifice']);

/** Tactics that win something: at least one named piece is taken and kept in every search. */
const WINNING = new Set<Motif['kind']>(['fork', 'skewer', 'discovered-attack', 'hanging', 'pin', 'discovered-check', 'double-check']);

const sameTactic = (a: Motif | undefined, b: Motif) => !!a && a.kind === b.kind && a.sets === b.sets;

/** The motifs of a move that hold in every search of it. `lines` start with the move itself; `prevUci` is the move before it. */
export function motifsThatHold(motifs: readonly Motif[], fen: string, side: CColor, lines: Lines, prevUci?: string): Motif[] {
  if (!motifs.some((m) => WINNING.has(m.kind) || TWO_MOVES.has(m.kind) || m.sets)) return [...motifs];
  const net = surelyGains(fen, lines);
  const kept = lines.map((l) => keptCaptures(fen, l, LINE_PLIES, side));
  return motifs.filter((m) => {
    if (m.sets) return lines.every((l) => sameTactic(setUp(fen, l), m));
    if (TWO_MOVES.has(m.kind)) return lines.every((l) => combinations(fen, l, prevUci).some((c) => c.kind === m.kind && c.target?.square === m.targets[0]?.square && c.square === m.square));
    if (!WINNING.has(m.kind)) return true;
    if (net < 2) return false;
    // Checks win whatever they win; the others name what they win.
    if (m.kind === 'discovered-check' || m.kind === 'double-check') return true;
    const targets = m.targets.filter((t) => t.role !== 'king');
    return kept.every((ks) => ks.some((k) => targets.some((t) => t.role === k.piece.role)));
  });
}
