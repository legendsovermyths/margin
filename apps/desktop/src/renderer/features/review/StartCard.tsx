import { startLabel, type Start } from '@margin/app/review/start';
import { Button, Kbd } from '../../design/components';
import { formatPct } from '../../lib/format';
import type { ReviewData } from './useReviewData';

/** How a review opens: what decided the game, accuracy in context, one thing done well, and what to go through. */
export function StartCard({ data, start, onGuide, onJump }: { data: ReviewData; start: Start; onGuide(): void; onJump(i: number): void }) {
  const { game } = data;
  const mine = game.myColor;
  // Your own accuracy comes first.
  const accuracy = [...start.accuracy].sort((a, b) => Number(b.color === mine) - Number(a.color === mine));
  return (
    <div className="start">
      <div>
        <h2 className="serif start-title">{start.headline}</h2>
        {start.detail && <p className="t-3">{start.detail}</p>}
      </div>
      {start.decided && <p className="start-text selectable">{start.decided}</p>}
      <dl className="start-facts">
        {accuracy.map((a) => (
          <div key={a.color}>
            <dt className="t-2">{a.color === mine ? 'Your accuracy' : mine ? 'Theirs' : (a.color === 'w' ? game.white : game.black).name}</dt>
            <dd>
              <span className="mono">{formatPct(a.value)}</span>
              {a.context && (a.color === mine || !mine) && <span className="t-3"> {a.context}</span>}
            </dd>
          </div>
        ))}
        {start.well && (
          <div>
            <dt className="t-2">Went well</dt>
            <dd>
              <button className="start-well" onClick={() => onJump(start.well!.ply + 1)}>
                {start.well.text}
              </button>
            </dd>
          </div>
        )}
      </dl>
      <div className="start-actions">
        {start.moments.length > 0 ? (
          <Button variant="primary" onClick={onGuide} title="Enter">
            {startLabel(start)}
          </Button>
        ) : (
          <p className="t-2">No mistakes to go through.</p>
        )}
        <Button variant="quiet" onClick={() => onJump(1)}>
          Step through the game <Kbd>→</Kbd>
        </Button>
      </div>
    </div>
  );
}
