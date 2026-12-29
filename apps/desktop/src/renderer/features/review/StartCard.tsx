import { startLabel, type Start } from '@margin/app/review/start';
import { Button, Kbd } from '../../design/components';
import { formatPct } from '../../lib/format';
import type { ReviewData } from './useReviewData';
import { useStory } from './useStory';
import { useNews } from '../you/useNews';

/** How a review opens: how the game went, accuracy in context, and what to go through. The Report tab has the rest of the story. */
export function StartCard({ data, start, onGuide, onJump }: { data: ReviewData; start: Start; onGuide(): void; onJump(i: number): void }) {
  const { game } = data;
  const mine = game.myColor;
  const told = useStory(data, start.takeaway?.tip);
  const news = useNews(game);
  // Your own accuracy comes first.
  const accuracy = [...start.accuracy].sort((a, b) => Number(b.color === mine) - Number(a.color === mine));
  return (
    <div className="start">
      <div>
        <h2 className="serif start-title">{start.headline}</h2>
        {(start.detail || news.rating) && <p className="t-3">{[start.detail, news.rating].filter(Boolean).join(' · ')}</p>}
        {news.line && <p className="serif start-news">{news.line}</p>}
      </div>
      {told && (
        <div className="selectable">
          <p className="start-story">{told.headline}</p>
          <p className="start-text t-2">{told.text}</p>
        </div>
      )}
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
