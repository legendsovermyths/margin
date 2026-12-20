import { BOARD_THEMES, PIECE_SETS, STUDY_BOARD, type BoardTheme, type BoardThemeId, type PieceSetId } from '../board';
import { useSettings } from './settings';

/** The board theme and piece set chosen in Settings (synced with the desktop). */
export function useBoardLook(): { theme: BoardTheme; pieceSet: PieceSetId } {
  const values = useSettings((s) => s.values);
  const theme = BOARD_THEMES[values.boardTheme as BoardThemeId] ?? STUDY_BOARD;
  const set = values.pieceSet as PieceSetId;
  return { theme, pieceSet: PIECE_SETS.some((p) => p.id === set) ? set : 'margin' };
}
