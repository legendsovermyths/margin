import { useNavigate } from 'react-router-dom';
import { sawMilestone, useJourney } from './useJourney';
import './you.css';

/** The best news since you last looked, once. */
export function FreshCard() {
  const navigate = useNavigate();
  const m = useJourney()?.journey.fresh;
  if (!m) return null;
  return (
    <div className="you-fresh">
      <button
        className="you-fresh-main"
        onClick={() => {
          void sawMilestone(m.at);
          navigate(`/game/${encodeURIComponent(m.gameId)}`);
        }}
      >
        <span className="serif you-fresh-title">{m.title}</span>
        <span className="t-2">{m.text}</span>
      </button>
      <button className="you-all" onClick={() => void sawMilestone(m.at)}>
        Dismiss
      </button>
    </div>
  );
}
