import type { ReactNode } from 'react';

/** One settings row: label and hint on the left, controls on the right. */
export function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-label">
        <p>{label}</p>
        {hint && <p className="set-hint t-3">{hint}</p>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}
