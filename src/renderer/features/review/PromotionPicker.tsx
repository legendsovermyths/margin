import { useApp } from '../../lib/appState';
import { pieceUrl } from '../../design/pieces';

/** Choose the promotion piece; sits over the board (its parent must be `position: relative`). */
export function PromotionPicker({ color, onPick, onCancel }: { color: 'white' | 'black'; onPick(role: string): void; onCancel(): void }) {
  const pieceSet = useApp((s) => s.settings?.pieceSet ?? 'cburnett');
  const c = color === 'white' ? 'w' : 'b';
  return (
    <div className="promo" onClick={onCancel}>
      <div className="promo-box" onClick={(e) => e.stopPropagation()}>
        {(
          [
            ['q', 'Q'],
            ['r', 'R'],
            ['b', 'B'],
            ['n', 'N'],
          ] as const
        ).map(([r, code]) => (
          <button key={r} className="promo-piece" onClick={() => onPick(r)} title={code}>
            <img src={pieceUrl(pieceSet, `${c}${code}`)} alt={code} />
          </button>
        ))}
      </div>
    </div>
  );
}
