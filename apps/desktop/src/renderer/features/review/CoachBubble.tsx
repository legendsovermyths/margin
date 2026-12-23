import type { ReactNode } from 'react';
import type { MoveClass } from '@margin/core/types';
import { ClassGlyph } from '../../design/glyphs/ClassGlyph';
import { pieceUrl } from '../../design/pieces';

/**
 * The coach's speech bubble: the Margin knight, then the class glyph,
 * headline, evaluation and the sentence. Actions sit under it.
 */
export function CoachBubble({
  cls,
  headline,
  evalText,
  children,
  note,
  tip,
  actions,
}: {
  cls?: MoveClass;
  headline: string;
  evalText?: string;
  children: ReactNode;
  /** A quieter second line. */
  note?: string;
  /** One thing to do next time. */
  tip?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="coach">
      <div className="coach-row">
        <img className="coach-mark" src={pieceUrl('margin', 'wN')} alt="" aria-hidden="true" />
        <div className="coach-bubble" role="status" aria-live="polite">
          <div className="coach-head">
            {cls && <ClassGlyph cls={cls} size={18} />}
            <span className="coach-headline">{headline}</span>
            {evalText && <span className="coach-eval mono">{evalText}</span>}
          </div>
          <p className="coach-text selectable">{typeof children === 'string' ? noBreak(children) : children}</p>
          {note && <p className="coach-note selectable">{noBreak(note)}</p>}
          {tip && (
            <p className="coach-note coach-tip selectable">
              <strong>Next time:</strong> {tip.charAt(0).toLowerCase() + tip.slice(1)}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="coach-actions">{actions}</div>}
    </div>
  );
}

/** Keep "d-pawn" and "O-O" together when the text wraps. */
function noBreak(s: string): string {
  return s.replace(/\b([a-h])-pawn/g, '$1\u2011pawn').replace(/O-O(-O)?/g, (m) => m.replace(/-/g, '\u2011'));
}
