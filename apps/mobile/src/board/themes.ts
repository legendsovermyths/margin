import type { BoardTheme } from './types';

// Values from the desktop's design/tokens.css. Themes without their own highlight use the Study one.
const HIGHLIGHT = 'rgba(255, 244, 200, 0.32)';
const CHECK = 'rgba(194, 86, 79, 0.55)';
const COORD = 'rgba(21, 22, 26, 0.55)';

const theme = (light: string, dark: string, highlight = HIGHLIGHT): BoardTheme => ({ light, dark, highlight, check: CHECK, coord: COORD });

/** The default Study board. */
export const STUDY_BOARD: BoardTheme = theme('#e6d8b8', '#9aa67a');

export type BoardThemeId = 'green' | 'brown' | 'slate' | 'ice' | 'walnut' | 'coral' | 'purple' | 'grey' | 'sand' | 'olive';

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  green: theme('#ebecd0', '#739552', 'rgba(255, 255, 51, 0.42)'),
  brown: theme('#f0d9b5', '#b58863', 'rgba(205, 210, 106, 0.6)'),
  slate: theme('#dee3e6', '#8ca2ad'),
  ice: theme('#e3eef4', '#7fa3bc'),
  walnut: theme('#e9cba0', '#a16a45', 'rgba(205, 210, 106, 0.55)'),
  coral: theme('#f4e3dc', '#d0877b'),
  purple: theme('#efeef6', '#8b7cb8'),
  grey: theme('#e3e3e1', '#a3a3a0'),
  sand: theme('#f3e5c6', '#c6a46b', 'rgba(205, 210, 106, 0.55)'),
  // tokens.css has no rule for olive, so on desktop it falls back to the Study board.
  olive: STUDY_BOARD,
};

export const BOARD_THEME_IDS = Object.keys(BOARD_THEMES) as BoardThemeId[];
