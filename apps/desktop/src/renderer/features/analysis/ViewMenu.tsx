import { useEffect, useRef, useState } from 'react';
import { Kbd } from '../../design/components';
import { useMode, useView, type ViewToggles } from './store';

type Flag = { [K in keyof ViewToggles]: ViewToggles[K] extends boolean ? K : never }[keyof ViewToggles];

const ITEMS: { key: Flag; label: string; kbd?: string; explore?: boolean }[] = [
  { key: 'engine', label: 'Engine', kbd: 'e', explore: true },
  { key: 'arrows', label: 'Engine arrows', explore: true },
  { key: 'threat', label: 'Threat', kbd: 'x', explore: true },
  { key: 'explorer', label: 'Openings', explore: true },
  { key: 'tablebase', label: 'Tablebase', explore: true },
  { key: 'evalBar', label: 'Eval bar' },
  { key: 'comments', label: 'Notes in the moves' },
  { key: 'coordinates', label: 'Coordinates' },
];

/** What the board and the panel show. Only what applies to the open tab is listed. */
export function ViewMenu() {
  const view = useView();
  const mode = useMode((s) => s.mode);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);

  return (
    <div className="vm" ref={ref}>
      <button className="vm-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        View
      </button>
      {open && (
        <div className="vm-menu" role="menu" aria-label="Show">
          {ITEMS.filter((i) => mode === 'explore' || !i.explore).map((i) => (
            <button key={i.key} role="menuitemcheckbox" aria-checked={view[i.key]} onClick={() => view.set({ [i.key]: !view[i.key] })}>
              <span className="vm-check" aria-hidden="true" />
              {i.label}
              {i.kbd && <Kbd>{i.kbd}</Kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
