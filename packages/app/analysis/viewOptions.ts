import type { HighlightKind } from '@margin/core/analysis/inspect';

/** Tools for looking closer. All off at first, except that bookmarks show once there are some. They sync with the board's view. */
export interface BoardTools {
  inspect: boolean;
  highlight: HighlightKind | 'none';
  lineGraph: boolean;
  bookmarks: boolean;
  foldLines: boolean;
}

export const DEFAULT_TOOLS: BoardTools = { inspect: false, highlight: 'none', lineGraph: false, bookmarks: true, foldLines: false };

export const HIGHLIGHTS: { id: BoardTools['highlight']; label: string }[] = [
  { id: 'none', label: 'Nothing' },
  { id: 'loose', label: 'Loose pieces' },
  { id: 'pins', label: 'Pins' },
  { id: 'pawns', label: 'Pawns' },
];

export type ViewFlag = 'inspect' | 'lineGraph' | 'bookmarks' | 'foldLines' | 'engine' | 'arrows' | 'threat' | 'explorer' | 'tablebase' | 'evalBar' | 'comments' | 'coordinates';

export interface ViewOption {
  key: ViewFlag;
  label: string;
  hint?: string;
  /** The desktop's shortcut. */
  kbd?: string;
  /** Only does something in Explore. */
  explore?: boolean;
}

/** What can be shown, in the order both apps list it. */
export const VIEW_GROUPS: { title: string; options: ViewOption[] }[] = [
  {
    title: 'Look closer',
    options: [
      { key: 'inspect', label: 'Inspect pieces', hint: 'See what attacks and defends a piece', kbd: 'i' },
      { key: 'lineGraph', label: 'Evaluation graph', hint: 'The ups and downs of this line' },
    ],
  },
  {
    title: 'Moves',
    options: [
      { key: 'bookmarks', label: 'Bookmarks', hint: 'Jump back to moves you marked' },
      { key: 'foldLines', label: 'Fold variations', hint: 'Side lines stay short until opened' },
      { key: 'comments', label: 'Notes' },
    ],
  },
  {
    title: 'Board',
    options: [
      { key: 'arrows', label: 'Engine arrows', explore: true },
      { key: 'threat', label: 'Threat', hint: 'What the opponent would like to play', kbd: 'x', explore: true },
      { key: 'evalBar', label: 'Eval bar' },
      { key: 'coordinates', label: 'Coordinates' },
    ],
  },
  {
    title: 'Analysis',
    options: [
      { key: 'engine', label: 'Engine', kbd: 'e', explore: true },
      { key: 'explorer', label: 'Openings', explore: true },
      { key: 'tablebase', label: 'Tablebase', hint: 'Endgames of seven pieces or fewer', explore: true },
    ],
  },
];
