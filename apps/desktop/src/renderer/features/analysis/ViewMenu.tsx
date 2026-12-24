import { useEffect, useRef, useState } from 'react';
import { HIGHLIGHTS, VIEW_GROUPS } from '@margin/app/analysis/viewOptions';
import { resetFolds } from '@margin/app/analysis/tools';
import { Choice, Kbd } from '../../design/components';
import { useMode, useView } from './store';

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

  const groups = VIEW_GROUPS.map((g) => ({ ...g, options: g.options.filter((o) => mode === 'explore' || !o.explore) })).filter((g) => g.options.length);

  return (
    <div className="vm" ref={ref}>
      <button className="vm-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        View
      </button>
      {open && (
        <div className="vm-menu" role="menu" aria-label="Show">
          {groups.map((g) => (
            <div key={g.title} className="vm-group" role="group" aria-label={g.title}>
              <p className="vm-title">{g.title}</p>
              {g.options.map((o) => (
                <button
                  key={o.key}
                  role="menuitemcheckbox"
                  aria-checked={view[o.key]}
                  aria-label={o.label}
                  onClick={() => {
                    if (o.key === 'foldLines') resetFolds();
                    view.set({ [o.key]: !view[o.key] });
                  }}
                >
                  <span className="vm-text">
                    <span>
                      {o.label} {o.kbd && <Kbd>{o.kbd}</Kbd>}
                    </span>
                    {o.hint && <span className="vm-hint">{o.hint}</span>}
                  </span>
                  <span className="vm-switch" aria-hidden="true" />
                </button>
              ))}
              {g.title === 'Look closer' && (
                <div className="vm-choice">
                  <Choice label="Highlight" items={HIGHLIGHTS} value={view.highlight} onChange={(highlight) => view.set({ highlight })} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
