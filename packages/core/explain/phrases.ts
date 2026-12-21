import type { Role } from 'chessops/types';
import type { Motif, MotifKind } from '../tactics/motifs';

/** Plain-English phrases for tactic motifs, built only from the motif's own evidence. */

export const PIECE: Record<Role, string> = { pawn: 'pawn', knight: 'knight', bishop: 'bishop', rook: 'rook', queen: 'queen', king: 'king' };

function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Verb phrase describing a motif, e.g. "forks the king and the rook". Only uses motif evidence. */
export function motifPhrase(m: Motif): string | undefined {
  const t = m.targets.map((x) => `the ${PIECE[x.role]}`);
  switch (m.kind) {
    case 'fork':
      return `forks ${list(t)}`;
    case 'pin':
      return t.length >= 2 ? `pins ${t[0]} to ${t[1]}` : undefined;
    case 'skewer':
      return t.length >= 2 ? `skewers ${t[0]} and ${t[1]}` : undefined;
    case 'discovered-attack':
      return m.by && t[0] ? `uncovers an attack by the ${PIECE[m.by.role]} on ${t[0]}` : undefined;
    case 'discovered-check':
      return 'gives a discovered check';
    case 'double-check':
      return 'gives a double check';
    case 'hanging':
      return m.targets[0] ? `wins the ${PIECE[m.targets[0].role]} on ${m.targets[0].square}` : undefined;
    case 'mate':
      return 'delivers checkmate';
    case 'back-rank-mate':
      return 'delivers a back-rank mate';
    case 'mate-threat':
      return m.mateIn ? `starts a forced mate in ${m.mateIn}` : undefined;
    case 'promotion':
      return 'promotes to a queen';
    case 'underpromotion':
      return m.by ? `underpromotes to a ${PIECE[m.by.role]}` : undefined;
  }
}

/** The most instructive motif first. */
const PRIORITY: MotifKind[] = [
  'mate',
  'back-rank-mate',
  'mate-threat',
  'double-check',
  'fork',
  'skewer',
  'discovered-check',
  'discovered-attack',
  'pin',
  'hanging',
  'promotion',
  'underpromotion',
];

export function primaryMotif(ms: readonly Motif[]): Motif | undefined {
  return [...ms].sort((a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind))[0];
}
