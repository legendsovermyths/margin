import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import './components.css';

type ButtonVariant = 'primary' | 'default' | 'quiet' | 'accent';

export function Button({
  variant = 'default',
  size = 'md',
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: 'sm' | 'md' }) {
  return <button {...rest} className={`btn btn-${variant} btn-${size} ${className ?? ''}`} />;
}

export function TextField({ label, hint, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: ReactNode }) {
  return (
    <label className={`field ${className ?? ''}`}>
      {label && <span className="field-label">{label}</span>}
      <input {...rest} className="field-input" spellCheck={false} />
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export interface TabItem<T extends string> {
  id: T;
  label: string;
}

export function Tabs<T extends string>({ items, value, onChange, className }: { items: TabItem<NoInfer<T>>[]; value: T; onChange(v: NoInfer<T>): void; className?: string }) {
  return (
    <div className={`tabs ${className ?? ''}`} role="tablist">
      {items.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === value} className="tab" onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** A row of quiet text toggles; one value selected. */
export function Choice<T extends string>({ items, value, onChange, label }: { items: TabItem<NoInfer<T>>[]; value: T; onChange(v: NoInfer<T>): void; label?: string }) {
  return (
    <div className="choice" role="radiogroup" aria-label={label}>
      {label && <span className="choice-label">{label}</span>}
      <div className="choice-items">
        {items.map((t) => (
          <button key={t.id} role="radio" aria-checked={t.id === value} className="choice-item" onClick={() => onChange(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ProgressLine({ value, className }: { value: number | undefined; className?: string }) {
  if (value === undefined) return null;
  return (
    <div className={`progress-line ${className ?? ''}`} role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="progress-line-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, value))})` }} />
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose(): void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('textarea, input, button')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <h2 className="sheet-title serif">{title}</h2>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-footer">{footer}</div>}
      </div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title serif">{title}</p>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

/** Section heading inside a panel: small sans label over a hairline. */
export function Section({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`section ${className ?? ''}`}>
      <header className="section-head">
        <h3 className="section-title">{title}</h3>
        {aside && <div className="section-aside">{aside}</div>}
      </header>
      {children}
    </section>
  );
}
