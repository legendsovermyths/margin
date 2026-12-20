// Piece sets: each is a folder of 12 SVGs bundled by Vite. Styles are injected once
// and scoped by the `data-pieces` attribute on <html>.
import type { PieceSet } from '@margin/core/types';

const files = import.meta.glob('../assets/pieces/*/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export const PIECE_SETS: { id: PieceSet; label: string }[] = [
  { id: 'margin', label: 'Margin' },
  { id: 'margin-soft', label: 'Margin Soft' },
  { id: 'cburnett', label: 'Cburnett' },
  { id: 'staunty', label: 'Staunty' },
  { id: 'merida', label: 'Merida' },
  { id: 'california', label: 'California' },
  { id: 'cardinal', label: 'Cardinal' },
  { id: 'maestro', label: 'Maestro' },
  { id: 'chessnut', label: 'Chessnut' },
  { id: 'fantasy', label: 'Fantasy' },
  { id: 'spatial', label: 'Spatial' },
  { id: 'celtic', label: 'Celtic' },
  { id: 'tatiana', label: 'Tatiana' },
  { id: 'fresca', label: 'Fresca' },
  { id: 'gioco', label: 'Gioco' },
  { id: 'cooke', label: 'Cooke' },
  { id: 'mpchess', label: 'MPChess' },
  { id: 'icpieces', label: 'IC Pieces' },
];

const ROLES: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };

export function pieceUrl(set: PieceSet, code: string): string | undefined {
  return files[`../assets/pieces/${set}/${code}.svg`];
}

let installed = false;

export function installPieceStyles(): void {
  if (installed) return;
  installed = true;
  const rules: string[] = [];
  for (const { id } of PIECE_SETS) {
    for (const c of ['w', 'b']) {
      for (const [k, role] of Object.entries(ROLES)) {
        const url = pieceUrl(id, `${c}${k}`);
        if (url) rules.push(`[data-pieces='${id}'] .cg-wrap piece.${role}.${c === 'w' ? 'white' : 'black'} { background-image: url(${JSON.stringify(url)}); }`);
      }
    }
  }
  const style = document.createElement('style');
  style.dataset.margin = 'pieces';
  style.textContent = rules.join('\n');
  document.head.appendChild(style);
}
