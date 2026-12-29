import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { TimeClass } from '@margin/core/types';
import type { Milestone } from '@margin/core/journey/milestones';
import { refreshStats, speedOf } from '@margin/app/journey/journey';
import { changeText, className, resultsText, weekLines, weekTitle } from '@margin/app/journey/words';
import { useAnalysis } from '../../analysis/manager';
import { useApp } from '../../lib/appState';
import { formatDate } from '../../lib/format';
import { Button, Choice, Empty, Section, Tabs } from '../../design/components';
import { fetchChesscomStats } from '../library/importer';
import { PatternsScreen } from '../patterns/PatternsScreen';
import { Focus } from './Focus';
import { HowYouPlay } from './HowYouPlay';
import { RatingLine } from './RatingLine';
import { StatsView } from './StatsView';
import { useJourney, type JourneyData } from './useJourney';
import './you.css';

const VIEWS = [
  { id: 'journey', label: 'Journey' },
  { id: 'style', label: 'How you play' },
  { id: 'stats', label: 'Statistics' },
  { id: 'patterns', label: 'Patterns' },
] as const;
type View = (typeof VIEWS)[number]['id'];

/** You across all your games: the journey, how you play, every statistic, and what keeps coming back. */
export function YouScreen() {
  const [params, setParams] = useSearchParams();
  const view = VIEWS.find((v) => v.id === params.get('view'))?.id ?? 'journey';
  const data = useJourney();
  const username = useApp((s) => s.settings?.chesscomUsername);
  useEffect(() => {
    if (data && username) refreshStats(data.chesscom, () => fetchChesscomStats(username));
  }, [data, username]);
  return (
    <div className="you">
      <header className="you-head">
        <h1 className="serif you-title">You</h1>
        {username && <p className="t-3">{username} on chess.com</p>}
      </header>
      <Tabs items={[...VIEWS]} value={view} onChange={(v: View) => setParams(v === 'journey' ? {} : { view: v }, { replace: true })} />
      {view === 'patterns' ? (
        <PatternsScreen />
      ) : !data ? null : !data.journey.games ? (
        <Empty title="No games of yours yet">Import your chess.com games in Library, and this page follows your rating, your milestones and how you play.</Empty>
      ) : view === 'style' ? (
        <HowYouPlay data={data} />
      ) : view === 'stats' ? (
        <StatsView data={data} />
      ) : (
        <JourneyView data={data} />
      )}
    </div>
  );
}

const MILESTONES = 6;

function JourneyView({ data }: { data: JourneyData }) {
  const [all, setAll] = useState(false);
  const { milestones } = data.journey;
  return (
    <div className="you-cols">
      <div className="you-col">
        <Speed data={data} />
        <Unreviewed data={data} />
        {!data.journey.whole && data.journey.rated.length > 0 && <p className="t-3">Milestones and your rating graph are complete once all your chess.com games are here. Import everything in Library.</p>}
      </div>
      <div className="you-col">
        <Focus data={data} />
        <WeekSection data={data} />
        {milestones.length > 0 && (
          <Section
            title="Milestones"
            aside={
              milestones.length > MILESTONES && (
                <button className="you-all" onClick={() => setAll((v) => !v)}>
                  {all ? 'Fewer' : `All ${milestones.length}`}
                </button>
              )
            }
          >
            <ul className="you-milestones">
              {(all ? milestones : milestones.slice(0, MILESTONES)).map((m) => (
                <MilestoneItem key={m.id} m={m} />
              ))}
            </ul>
          </Section>
        )}
      </div>
    </div>
  );
}

function MilestoneItem({ m }: { m: Milestone }) {
  const navigate = useNavigate();
  return (
    <li>
      <button className="you-milestone" onClick={() => navigate(`/game/${encodeURIComponent(m.gameId)}`)}>
        <span className="serif you-milestone-title">{m.title}</span>
        <span className="t-3">{formatDate(m.at)}</span>
        <span className="t-2 you-milestone-text">{m.text}</span>
      </button>
    </li>
  );
}

const RESULT = { 1: 'W', 0.5: 'D', 0: 'L' } as const;

function Speed({ data }: { data: JourneyData }) {
  const navigate = useNavigate();
  const open = (id: string) => navigate(`/game/${encodeURIComponent(id)}`);
  const { journey: j, summaries, now, chesscom } = data;
  const [picked, setPicked] = useState<TimeClass>();
  const speed = picked && j.classes.includes(picked) ? picked : j.main;
  const at = useMemo(() => (speed ? speedOf(j, speed, summaries, now, chesscom) : undefined), [j, speed, summaries, now, chesscom]);
  if (!speed || !at) return <p className="t-2">Rated chess.com games show here as your rating over time.</p>;
  const { overview: o, line } = at;
  const first = Math.min(10, o.points.length - 1);
  const peak = o.points.reduce((a, x, i) => (i >= first && x.rating >= o.points[a]!.rating ? i : a), first);
  return (
    <section className="you-speed">
      {j.classes.length > 1 && <Choice value={speed} onChange={setPicked} items={j.classes.map((c) => ({ id: c, label: className(c) }))} />}
      <div className="you-figures">
        <div>
          <p className="serif you-rating">{o.rating}</p>
          <p className="t-3">{o.change ? changeText(o.change.by, o.change.days) : className(speed)}</p>
        </div>
        {o.peak && (
          <div>
            <p className="serif you-peak t-2">{o.peak.rating}</p>
            <p className="t-3">highest, {formatDate(o.peak.at)}</p>
          </div>
        )}
      </div>
      {line && <p className="serif you-line">{line}</p>}
      {o.points.length > 2 && <RatingLine points={o.points} peak={o.points[peak]!.rating !== o.peak?.rating || peak === o.points.length - 1 ? undefined : peak} onOpen={open} />}
      <div className="you-record">
        <p className="t-2">{resultsText(o)}</p>
        <ol className="you-form" aria-label="Last games">
          {o.form.map((x, i) => (
            <li key={i} className={`mono ${x === 1 ? 'is-won' : ''}`}>
              {RESULT[x]}
            </li>
          ))}
        </ol>
      </div>
      {o.bestWin && (
        <p className="t-2">
          Best win:{' '}
          <button className="start-well" onClick={() => open(o.bestWin!.gameId)}>
            {o.bestWin.opponent}
          </button>
          , rated {o.bestWin.rating}
        </p>
      )}
    </section>
  );
}

function WeekSection({ data }: { data: JourneyData }) {
  const navigate = useNavigate();
  const { week } = data.journey;
  if (!week) return null;
  return (
    <Section title={weekTitle(week)}>
      <dl className="you-week">
        {weekLines(week).map((l) => (
          <div key={l.label}>
            <dt>{l.label}</dt>
            <dd className="t-2">
              {l.gameId ? (
                <button className="start-well" onClick={() => navigate(`/game/${encodeURIComponent(l.gameId!)}`)}>
                  {l.text}
                </button>
              ) : (
                l.text
              )}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function Unreviewed({ data }: { data: JourneyData }) {
  const enqueue = useAnalysis((s) => s.enqueue);
  const busy = useAnalysis((s) => s.queue.length + (s.currentId ? 1 : 0));
  const ready = useApp((s) => s.engine?.state === 'ready');
  const left = data.games.filter((g) => g.myColor && !g.analysedAt);
  if (!left.length) return null;
  return (
    <div className="you-left">
      <p className="t-2">{busy ? `Reviewing, ${busy} to go.` : `${left.length} of your ${data.journey.games} games ${left.length === 1 ? 'isn’t' : 'aren’t'} reviewed. Reviews tell this page how you play.`}</p>
      {!busy && (
        <Button size="sm" disabled={!ready} onClick={() => enqueue(left.map((g) => g.id))}>
          {left.length === 1 ? 'Review it' : `Review ${left.length}`}
        </Button>
      )}
    </div>
  );
}
