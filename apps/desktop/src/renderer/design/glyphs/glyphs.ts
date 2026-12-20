import type { MoveClass } from '@margin/core/types';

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

/** PGN NAG-style symbol for each class, used in text and export. */
export const CLASS_SYMBOL: Partial<Record<MoveClass, string>> = {
  brilliant: '!!',
  great: '!',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
};

const INK = '#15161A';
const S = `stroke="${INK}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"`;

/** Mark drawn inside the 16×16 disc. One stroke weight for every class. */
function mark(cls: MoveClass): string {
  switch (cls) {
    case 'brilliant':
      return `<path d="M5.75 4v4.75M10.25 4v4.75" ${S}/><circle cx="5.75" cy="11.5" r="0.9" fill="${INK}"/><circle cx="10.25" cy="11.5" r="0.9" fill="${INK}"/>`;
    case 'great':
      return `<path d="M8 4v4.75" ${S}/><circle cx="8" cy="11.5" r="0.9" fill="${INK}"/>`;
    case 'best':
      return `<path d="M8 3.6l1.3 2.7 2.9.4-2.1 2 .5 2.9L8 10.2l-2.6 1.4.5-2.9-2.1-2 2.9-.4z" fill="${INK}"/>`;
    case 'excellent':
      return `<path d="M4.9 8.2l2.1 2.1 4.1-4.4" ${S}/>`;
    case 'good':
      return `<circle cx="8" cy="8" r="2.6" ${S}/>`;
    case 'book':
      return `<path d="M8 5.2C6.9 4.5 5.4 4.3 4 4.5v6.6c1.4-.2 2.9 0 4 .7 1.1-.7 2.6-.9 4-.7V4.5c-1.4-.2-2.9 0-4 .7zM8 5.2v6.6" ${S}/>`;
    case 'inaccuracy':
      return `<path d="M3.9 5.6c0-1.1.9-1.8 1.9-1.8s1.9.7 1.9 1.7c0 1.2-1.6 1.4-1.6 2.7" ${S}/><circle cx="6.1" cy="11.5" r="0.9" fill="${INK}"/><path d="M11.1 4v4.75" ${S}/><circle cx="11.1" cy="11.5" r="0.9" fill="${INK}"/>`;
    case 'mistake':
      return `<path d="M6 5.8c0-1.2 1-2 2-2s2 .8 2 1.9c0 1.4-1.7 1.6-1.7 3" ${S}/><circle cx="8.3" cy="11.6" r="0.9" fill="${INK}"/>`;
    case 'blunder':
      return `<path d="M3.4 5.8c0-1.1.9-1.9 1.9-1.9s1.9.8 1.9 1.8c0 1.3-1.6 1.5-1.6 2.8M8.8 5.8c0-1.1.9-1.9 1.9-1.9s1.9.8 1.9 1.8c0 1.3-1.6 1.5-1.6 2.8" ${S}/><circle cx="5.6" cy="11.6" r="0.9" fill="${INK}"/><circle cx="11" cy="11.6" r="0.9" fill="${INK}"/>`;
    case 'miss':
      return `<path d="M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2" ${S}/>`;
    case 'forced':
      return `<path d="M4.5 8h7M8.8 5.3L11.5 8l-2.7 2.7" ${S}/>`;
  }
}

/** Inner SVG markup in a 16×16 coordinate space. */
export function glyphMarkup(cls: MoveClass): string {
  return `<circle cx="8" cy="8" r="8" fill="${CLASS_COLOR[cls]}"/>${mark(cls)}`;
}

/** Markup for chessground's customSvg (100×100 per square): glyph in the top-right corner. */
export function boardGlyph(cls: MoveClass): string {
  return `<g transform="translate(64 -2) scale(2.4)"><g class="glyph-pop"><circle cx="8" cy="8" r="8.6" fill="rgba(0,0,0,0.25)"/>${glyphMarkup(cls)}</g></g>`;
}
