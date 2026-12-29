import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { openingRecords, patternsOf, recordText, type Pattern } from '@margin/core/patterns/patterns';
import type { Game } from '@margin/core/types';
import { Button, Empty, Section } from '../../design/components';
import { useAnalysis } from '../../analysis/manager';
import { useApp } from '../../lib/appState';
import { db } from '../../db/schema';
import { formatDate, formatPct } from '../../lib/format';
import { shouldRefresh } from '@margin/app/analysis/outdated';
import './patterns.css';

/** Examples shown per pattern. */
const EXAMPLES = 3;

/** What keeps coming back across your reviewed games. */
export function PatternsScreen() {
  const summaries = useLiveQuery(() => db.gameSummary.toArray(), []);
  const answers = useLiveQuery(async () => (await db.puzzleAttempts.where('source').equals('games').toArray()).map((a) => a.because), []);
  const games = useLiveQuery(async () => new Map((await db.games.toArray()).map((g) => [g.id, g])), []);
  const enqueue = useAnalysis((s) => s.enqueue);
  const queued = useAnalysis((s) => s.queue.length + (s.currentId ? 1 : 0));
  const ready = useApp((s) => s.engine?.state === 'ready');
  const preset = useApp((s) => s.settings?.enginePreset ?? 'balanced');
  const p = useMemo(() => patternsOf(summaries ?? [], answers ?? []), [summaries, answers]);
  const openings = useMemo(() => openingRecords(summaries ?? []), [summaries]);
  if (!summaries || !games) return null;

  // A deeper review from another device is left for that device: redoing it here would replace it with a shallower one.
  const mine = p.outdated.filter((id) => shouldRefresh(games.get(id) ?? {}, ['summary'], preset));
  const others = p.outdated.length - mine.length;
  const update = p.outdated.length > 0 && (
    <div className="pat-update">
      <p className="t-2">
        {p.outdated.length === 1 ? 'One review was' : `${p.outdated.length} reviews were`} made by an older version. Update to grade all your games by the same rules, so they can be compared.
        {others ? ` ${others} of them ${others === 1 ? 'was' : 'were'} made at another depth, so ${others === 1 ? 'it’s' : 'they’re'} best updated on the device that made ${others === 1 ? 'it' : 'them'}.` : ''}
        {queued ? ` ${queued} in progress.` : ''}
      </p>
      {mine.length > 0 && (
        <Button size="sm" disabled={!ready || queued > 0} onClick={() => enqueue(mine)}>
          Update {mine.length === 1 ? 'one' : mine.length}
        </Button>
      )}
    </div>
  );

  const missing = p.needed - p.games;
  return (
    <div className="patterns">
      <header>
        <h1 className="serif pat-title">Patterns</h1>
        {missing <= 0 && <p className="t-3">From your last {p.games} reviewed games</p>}
      </header>
      {update}
      {missing > 0 ? (
        <Empty title={`Review ${missing} more ${missing === 1 ? 'game' : 'games'} to see what keeps coming back`}>
          {`A pattern needs at least ${p.needed} of your own games, so one bad day doesn’t count as a habit. Set your chess.com username in Settings so Margin knows which side is yours.`}
        </Empty>
      ) : (
        <>
          <Section title="What costs you the most">
            {p.costs.length ? <PatternList items={p.costs} games={games} /> : <p className="t-2">Nothing comes back often enough to call a habit.</p>}
          </Section>
          {p.fading.length > 0 && (
            <Section title="Getting better">
              <PatternList items={p.fading} games={games} />
            </Section>
          )}
          {p.next && (
            <Section title="The next step up" aside="from your finer points">
              <PatternList items={[p.next]} games={games} />
            </Section>
          )}
          {(p.facts.length > 0 || p.finds > 0) && (
            <Section title="Good to know">
              <ul className="pat-facts">
                {p.finds > 0 && <li>{p.finds === 1 ? 'You found one good move' : `You found ${p.finds} good moves`} that most players at your level miss.</li>}
                {p.facts.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
      {openings.length > 0 && (
        <Section title="Your openings">
          <table className="pat-openings">
            <thead>
              <tr>
                <th scope="col">Opening</th>
                <th scope="col">As</th>
                <th scope="col">Results</th>
                <th scope="col">Accuracy</th>
                <th scope="col">Theory ends</th>
              </tr>
            </thead>
            <tbody>
              {openings.slice(0, 12).map((o) => (
                <tr key={`${o.color}${o.name}`}>
                  <td>{o.name}</td>
                  <td className="t-2">{o.color === 'w' ? 'White' : 'Black'}</td>
                  <td className="t-2">{recordText(o)}</td>
                  <td className="mono">{formatPct(o.accuracy)}</td>
                  <td className="t-2">move {o.leavesOn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
    </div>
  );
}

const TREND = { less: ' · less often lately', more: ' · more often lately' };

function PatternList({ items, games }: { items: Pattern[]; games: Map<string, Game> }) {
  const navigate = useNavigate();
  return (
    <ul className="pat-list">
      {items.map((x) => (
        <li key={x.tip}>
          <p className="serif pat-tip">{x.text}</p>
          <p className="t-3">
            In {x.games} of {x.of} games{x.trend ? TREND[x.trend] : ''}
          </p>
          <div className="pat-examples">
            {x.examples.slice(0, EXAMPLES).flatMap((e) => {
              const g = games.get(e.gameId);
              if (!g) return [];
              const opponent = (g.myColor === 'w' ? g.black : g.white).name;
              return [
                <button key={e.gameId} className="pat-example" onClick={() => navigate(`/game/${encodeURIComponent(e.gameId)}?ply=${e.ply + 1}`)}>
                  Move {Math.floor(e.ply / 2) + 1} against {opponent}, {formatDate(g.playedAt)}
                </button>,
              ];
            })}
          </div>
        </li>
      ))}
    </ul>
  );
}
