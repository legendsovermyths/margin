import type { PhaseAccuracy, Told } from '@margin/app/review/story';
import { capitalise, formatPct } from '../../lib/format';

/** The game in chapters; a click opens the board where one happens. */
export function Chapters({ told, onJump }: { told: Told; onJump(i: number): void }) {
  return (
    <ol className="story-chapters">
      {told.chapters.map((c) => (
        <li key={c.id}>
          <button className="story-chapter" onClick={() => onJump(c.at)}>
            <i className={`story-dot tone-${c.tone}`} />
            <span className="story-title">{c.title}</span>
            <span className="t-2">{c.detail}</span>
            <span className="mono t-3">{c.chances}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** What went best, what cost most, the clock, and one thing to do next time. */
export function StoryRows({ told, onJump }: { told: Told; onJump(i: number): void }) {
  if (!told.rows.length && !told.tip) return null;
  return (
    <dl className="story-rows">
      {told.rows.map((r) => (
        <div key={r.id}>
          <dt>{r.label}</dt>
          <dd className="t-2">
            {r.at === undefined ? (
              r.text
            ) : (
              <button className="start-well" onClick={() => onJump(r.at!)}>
                {r.text}
              </button>
            )}
          </dd>
        </div>
      ))}
      {told.tip && (
        <div>
          <dt>Next time</dt>
          <dd className="t-2">{told.tip}</dd>
        </div>
      )}
    </dl>
  );
}

/** Your accuracy in each phase, beside your own average. */
export function PhaseRow({ phases }: { phases: readonly PhaseAccuracy[] }) {
  if (!phases.length) return null;
  return (
    <div className="phase-row">
      {phases.map((p) => (
        <div key={p.phase}>
          <p className="t-2">{capitalise(p.phase)}</p>
          <p className="phase-value serif">{formatPct(p.value, 0)}</p>
          <p className="t-3">{p.usual !== undefined ? `you average ${formatPct(p.usual, 0)}` : 'accuracy'}</p>
        </div>
      ))}
    </div>
  );
}
