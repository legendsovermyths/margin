import type { Brush, UserBrush } from './types';

export interface BrushStyle {
  color: string;
  opacity: number;
  /** chessground units: 64ths of a square. */
  lineWidth: number;
}

/** The desktop board's brushes (Board.tsx / lib/arrows.ts), with the engine's move in green. */
export const BRUSHES: Record<Brush, BrushStyle> = {
  /** The better or best move, in Review and on the analysis board: green, so the board's one red stays the threat. */
  better: { color: '#629924', opacity: 0.82, lineWidth: 10 },
  threat: { color: '#CA3431', opacity: 0.7, lineWidth: 9 },
  explorer: { color: '#5B8BB8', opacity: 0.55, lineWidth: 9 },
  green: { color: '#2F7D3A', opacity: 0.9, lineWidth: 10 },
  red: { color: '#C24A44', opacity: 0.85, lineWidth: 10 },
  blue: { color: '#4C82B8', opacity: 0.85, lineWidth: 10 },
  yellow: { color: '#D9A23D', opacity: 0.85, lineWidth: 10 },
};

export const USER_BRUSHES: readonly UserBrush[] = ['green', 'red', 'blue', 'yellow'];
