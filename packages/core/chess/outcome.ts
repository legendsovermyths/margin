import type { TablebaseCategory } from '../types';

/** Practical outcome rank: 2 win, 1 draw (incl. 50-move-rule results), 0 loss, −1 unknown. */
export function outcomeRank(c: TablebaseCategory): number {
  if (c === 'win') return 2;
  if (c === 'draw' || c === 'cursed-win' || c === 'blessed-loss') return 1;
  if (c === 'loss') return 0;
  return -1;
}

const FLIP: Record<TablebaseCategory, TablebaseCategory> = {
  win: 'loss',
  'cursed-win': 'blessed-loss',
  'maybe-win': 'maybe-loss',
  draw: 'draw',
  unknown: 'unknown',
  'maybe-loss': 'maybe-win',
  'blessed-loss': 'cursed-win',
  loss: 'win',
};

/** A result seen from the other side. */
export function flipCategory(c: TablebaseCategory): TablebaseCategory {
  return FLIP[c];
}
