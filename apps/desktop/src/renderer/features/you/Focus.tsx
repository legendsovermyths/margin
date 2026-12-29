import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { focusTheme, puzzlesLine } from '@margin/app/journey/journey';
import { sparringText } from '@margin/app/journey/words';
import { playOnPositions, sparringElo } from '@margin/app/journey/playOn';
import type { WinprobOutput } from '@margin/core/pipeline/passes';
import { Button, Section } from '../../design/components';
import { db } from '../../db/schema';
import { formatDate } from '../../lib/format';
import { workOn, type JourneyData } from './useJourney';

/** The weakest Stockfish plays at (PractisePanel's choices). */
const ELOS = [1320, 1500, 1800, 2100, 2400, 2700];

/** The one thing to work on: what it is, how it is going, and where to practise it. */
export function Focus({ data }: { data: JourneyData }) {
  const navigate = useNavigate();
  const { focus, choices } = data.journey;
  const [open, setOpen] = useState<'choose' | 'positions'>();
  const top = choices[0];
  if (!focus && !top)
    return (
      <Section title="What to work on">
        <p className="t-2">{data.journey.reviewed < 8 ? 'Review a few more games, and Margin picks the one thing that would help you most.' : 'Nothing costs you enough to single out. Keep going.'}</p>
      </Section>
    );
  const id = focus?.kept.id ?? top!.id;
  const theme = focusTheme(id);
  const pick = (c: Parameters<typeof workOn>[0]) => {
    setOpen(undefined);
    void workOn(c);
  };
  return (
    <Section title={focus ? 'Working on' : 'What to work on'}>
      <div className="you-focus">
        <p className="serif you-focus-title">{focus?.title ?? top!.title}</p>
        <p className="t-2">{focus?.progress.text ?? top!.why}</p>
        {focus && theme && <p className="t-3">{puzzlesLine(id, data.today, data.now)}</p>}
        {focus?.progress.done && <p className="t-2">You could move on to something new.</p>}
        <div className="you-actions">
          {!focus && (
            <Button size="sm" variant="primary" onClick={() => pick(top!)}>
              Work on this
            </Button>
          )}
          {focus && id === 'finish' && (
            <Button size="sm" variant="primary" aria-expanded={open === 'positions'} onClick={() => setOpen(open === 'positions' ? undefined : 'positions')}>
              Play won positions
            </Button>
          )}
          {focus && id !== 'finish' && theme && (
            <Button size="sm" variant="primary" onClick={() => navigate('/tactics')}>
              Today’s puzzles
            </Button>
          )}
          {(focus || choices.length > 1) && (
            <Button size="sm" variant="quiet" aria-expanded={open === 'choose'} onClick={() => setOpen(open === 'choose' ? undefined : 'choose')}>
              {focus ? 'Change' : 'Something else'}
            </Button>
          )}
        </div>
        {open === 'choose' && (
          <ul className="you-choices">
            {choices.filter((c) => c.id !== id).slice(0, 5).map((c) => (
              <li key={c.id}>
                <button className="you-choice" onClick={() => pick(c)}>
                  <span>{c.title}</span>
                  <span className="t-3">{c.why}</span>
                </button>
              </li>
            ))}
            {focus && (
              <li>
                <button className="you-choice" onClick={() => pick(null)}>
                  Nothing for now
                </button>
              </li>
            )}
          </ul>
        )}
        {open === 'positions' && <PlayOn data={data} />}
      </div>
    </Section>
  );
}

/** Positions you were winning in games you didn't win, to finish against Stockfish. */
function PlayOn({ data }: { data: JourneyData }) {
  const navigate = useNavigate();
  const list = useLiveQuery(
    () => playOnPositions({ games: data.games, summaries: data.summaries, plies: (id) => db.plies.where('gameId').equals(id).sortBy('index'), winprob: async (id) => (await db.annotations.get([id, 'winprob']))?.data as WinprobOutput | undefined }),
    [data.games, data.summaries],
  );
  if (!list) return null;
  if (!list.length) return <p className="t-2">No won position got away lately.</p>;
  const elo = sparringElo(data.journey.rated.at(-1)?.rating, ELOS);
  return (
    <ul className="you-choices">
      <li className="t-3">You were winning here. Win it this time, against {sparringText(elo)}.</li>
      {list.map((x) => (
        <li key={x.gameId}>
          <button className="you-choice you-position" onClick={() => navigate(`/analysis?game=${encodeURIComponent(x.gameId)}&ply=${x.ply}&play=${elo ?? 'full'}`)}>
            <span>Against {x.opponent}</span>
            <span className="t-3">
              {x.chances}% · {formatDate(x.playedAt)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
