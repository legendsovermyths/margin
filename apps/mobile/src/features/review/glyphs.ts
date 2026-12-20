import type { MoveClass } from '@margin/core/types';

// The desktop's move-class labels, colours and glyphs (design/glyphs/glyphs.ts), drawn with react-native-svg.

export const CLASS_LABEL: Record<MoveClass, string> = {
  brilliant: 'Brilliant',
  great: 'Great',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  book: 'Book',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  miss: 'Miss',
  blunder: 'Blunder',
  forced: 'Forced',
};

export const CLASS_COLOR: Record<MoveClass, string> = {
  brilliant: '#1BACA6',
  great: '#5B8BB8',
  best: '#7FA650',
  excellent: '#9AA67A',
  good: '#8F8B82',
  book: '#A88B67',
  inaccuracy: '#E3B341',
  mistake: '#E58F2A',
  miss: '#C86B6B',
  blunder: '#CA3431',
  forced: '#77746D',
};

/** Classes worth a mark in the move list and on the graph. */
export const MARGIN_CLASSES: ReadonlySet<MoveClass> = new Set(['brilliant', 'great', 'miss', 'inaccuracy', 'mistake', 'blunder']);

export const GLYPH_INK = '#15161A';

/** One part of a glyph's mark in the 16×16 disc: a stroked path, a filled path, or a dot. */
export type MarkPart = { stroke: string } | { fill: string } | { dot: [number, number] };

const dot = (x: number, y: number): MarkPart => ({ dot: [x, y] });

export const CLASS_MARK: Record<MoveClass, MarkPart[]> = {
  brilliant: [{ stroke: 'M5.75 4v4.75M10.25 4v4.75' }, dot(5.75, 11.5), dot(10.25, 11.5)],
  great: [{ stroke: 'M8 4v4.75' }, dot(8, 11.5)],
  best: [{ fill: 'M8 3.6l1.3 2.7 2.9.4-2.1 2 .5 2.9L8 10.2l-2.6 1.4.5-2.9-2.1-2 2.9-.4z' }],
  excellent: [{ stroke: 'M4.9 8.2l2.1 2.1 4.1-4.4' }],
  good: [{ stroke: 'M5.4 8a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0' }],
  book: [{ stroke: 'M8 5.2C6.9 4.5 5.4 4.3 4 4.5v6.6c1.4-.2 2.9 0 4 .7 1.1-.7 2.6-.9 4-.7V4.5c-1.4-.2-2.9 0-4 .7zM8 5.2v6.6' }],
  inaccuracy: [{ stroke: 'M3.9 5.6c0-1.1.9-1.8 1.9-1.8s1.9.7 1.9 1.7c0 1.2-1.6 1.4-1.6 2.7' }, dot(6.1, 11.5), { stroke: 'M11.1 4v4.75' }, dot(11.1, 11.5)],
  mistake: [{ stroke: 'M6 5.8c0-1.2 1-2 2-2s2 .8 2 1.9c0 1.4-1.7 1.6-1.7 3' }, dot(8.3, 11.6)],
  blunder: [
    { stroke: 'M3.4 5.8c0-1.1.9-1.9 1.9-1.9s1.9.8 1.9 1.8c0 1.3-1.6 1.5-1.6 2.8M8.8 5.8c0-1.1.9-1.9 1.9-1.9s1.9.8 1.9 1.8c0 1.3-1.6 1.5-1.6 2.8' },
    dot(5.6, 11.6),
    dot(11, 11.6),
  ],
  miss: [{ stroke: 'M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2' }],
  forced: [{ stroke: 'M4.5 8h7M8.8 5.3L11.5 8l-2.7 2.7' }],
};

/** "a mistake", "an inaccuracy", "a miss". */
export function withArticle(cls: MoveClass): string {
  const word = CLASS_LABEL[cls].toLowerCase();
  return `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`;
}
