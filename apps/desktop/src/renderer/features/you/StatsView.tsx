import { useMemo, useState } from 'react';
import type { CountGroup, StatGroup } from '@margin/core/play/stats';
import type { TimeClass } from '@margin/core/types';
import { yourStats } from '@margin/app/journey/journey';
import { className, winShare } from '@margin/app/journey/words';
import { Choice, Empty, Section } from '../../design/components';
import { formatPct } from '../../lib/format';
import type { JourneyData } from './useJourney';

const PERIODS = [
  { id: 'all', label: 'All time' },
  { id: '90', label: '90 days' },
  { id: '30', label: '30 days' },
  { id: '7', label: '7 days' },
] as const;

/** Your results split every way, with a remark only where it is more than chance. */
export function StatsView({ data }: { data: JourneyData }) {
  const [speed, setSpeed] = useState<TimeClass | 'all'>();
  const [days, setDays] = useState<(typeof PERIODS)[number]['id']>('all');
  const at = speed ?? data.journey.main ?? 'all';
  const stats = useMemo(() => yourStats(data.games, data.summaries, data.now, { ...(at === 'all' ? {} : { timeClass: at }), ...(days === 'all' ? {} : { days: Number(days) }) }), [data, at, days]);
  return (
    <div className="you-stats">
      <div className="you-filters">
        <Choice value={at} onChange={setSpeed} items={[...data.journey.classes.map((c) => ({ id: c as TimeClass | 'all', label: className(c) })), { id: 'all', label: 'All' }]} />
        <Choice value={days} onChange={setDays} items={[...PERIODS]} />
      </div>
      {stats.games ? (
        <>
          <p className="t-3">
            {stats.games} {stats.games === 1 ? 'game' : 'games'}, {stats.reviewed} reviewed. Where nothing is said, the difference may be chance.
          </p>
          <div className="you-grid">
            {stats.groups.map((g) => (
              <Split key={g.id} g={g} />
            ))}
            {stats.counts.map((c) => (
              <Counts key={c.id} c={c} />
            ))}
          </div>
        </>
      ) : (
        <Empty title="No games in this period" />
      )}
    </div>
  );
}

function Split({ g }: { g: StatGroup }) {
  return (
    <Section title={g.title} className="you-cell">
      <table className="you-table">
        <thead>
          <tr>
            <th scope="col" />
            <th scope="col">Games</th>
            <th scope="col">Won</th>
            <th scope="col">Accuracy</th>
          </tr>
        </thead>
        <tbody>
          {g.rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">
                {r.label}
                <span className="you-bar" aria-hidden>
                  <i className="won" style={{ flex: r.won }} />
                  <i className="drawn" style={{ flex: r.drawn }} />
                  <i style={{ flex: r.lost }} />
                </span>
              </th>
              <td className="mono">{r.games}</td>
              <td className="mono">{winShare(r)}</td>
              <td className="mono t-3">{formatPct(r.accuracy, 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {g.note && <p className="serif you-note">{g.note}</p>}
    </Section>
  );
}

function Counts({ c }: { c: CountGroup }) {
  const most = Math.max(...c.rows.map((r) => r.count));
  return (
    <Section title={c.title} className="you-cell">
      <table className="you-table">
        <tbody>
          {c.rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">
                {r.label}
                <span className="you-bar you-count" aria-hidden style={{ width: `${(100 * r.count) / most}%` }} />
              </th>
              <td className="mono">{r.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
