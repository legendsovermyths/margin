import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { STYLE_NEEDS, type Trait } from '@margin/core/play/traits';
import type { TimeClass } from '@margin/core/types';
import { howYouPlay } from '@margin/app/journey/journey';
import { className } from '@margin/app/journey/words';
import { Choice, Empty, Section } from '../../design/components';
import { formatDate } from '../../lib/format';
import type { JourneyData } from './useJourney';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Your style in numbers, each next to players at your level. Only what chance would rarely do is called a trait. */
export function HowYouPlay({ data }: { data: JourneyData }) {
  const [picked, setPicked] = useState<TimeClass>();
  const speed = picked ?? data.journey.main;
  const style = useMemo(() => (speed ? howYouPlay(data.games, data.summaries, speed) : undefined), [data, speed]);
  const strong = style?.traits.filter((t) => t.text) ?? [];
  const usual = style?.traits.filter((t) => t.verdict === 'usual') ?? [];
  const few = style?.traits.filter((t) => t.verdict === 'few') ?? [];
  return (
    <div className="you-style">
      {data.journey.classes.length > 1 && speed && <Choice value={speed} onChange={setPicked} items={data.journey.classes.map((c) => ({ id: c, label: className(c) }))} />}
      {!style ? (
        <Empty title={`Review ${STYLE_NEEDS} games to see how you play`}>One game says little about a style. Ten begin to.</Empty>
      ) : (
        <>
          <div>
            <h2 className="serif you-headline">{style.headline}</h2>
            <p className="t-3">
              From your last {style.games} reviewed {speed} games{style.compared ? ', next to Lichess players at your level' : ''}.
            </p>
          </div>
          <div className="you-cols">
            {!style.compared && <Figures title="Your figures" traits={few} />}
            {style.compared && <Section title={strong.length ? 'What stands out' : 'Nothing stands out yet'} className="you-col">
              {strong.length ? strong.map((t) => <TraitCard key={t.id} t={t} data={data} />) : <p className="t-2">A figure is called a trait once it is further from your level than chance would explain.</p>}
            </Section>}
            <div className="you-col">
              <Figures title="Like others at your level" traits={usual} />
              {style.compared && <Figures title="Too few games to compare" traits={few} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Figures({ title, traits }: { title: string; traits: readonly Trait[] }) {
  if (!traits.length) return null;
  const compared = traits.some((t) => t.peers);
  return (
    <Section title={title} className="you-col">
      <table className="you-table">
        <thead>
          <tr>
            <th scope="col" />
            <th scope="col">You</th>
            {compared && <th scope="col">Your level</th>}
          </tr>
        </thead>
        <tbody>
          {traits.map((t) => (
            <tr key={t.id}>
              <th scope="row">
                {t.label}
                <span className="t-3">{cap(t.basis)}</span>
              </th>
              <td className="mono">{t.value}</td>
              {compared && <td className="mono t-3">{t.peers ?? '–'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function TraitCard({ t, data }: { t: Trait; data: JourneyData }) {
  const navigate = useNavigate();
  const games = t.examples.flatMap((id) => data.games.find((g) => g.id === id) ?? []);
  return (
    <div className="you-trait">
      <p className="serif you-trait-text">{t.text}</p>
      <div className="you-compare">
        <div>
          <p className="serif you-value">{t.value}</p>
          <p className="t-3">you</p>
        </div>
        <div>
          <p className="serif you-value t-3">{t.peers}</p>
          <p className="t-3">your level</p>
        </div>
      </div>
      <p className="t-3">{cap(t.basis)}</p>
      {games.map((g) => (
        <button key={g.id} className="you-choice you-position" onClick={() => navigate(`/game/${encodeURIComponent(g.id)}`)}>
          <span>Against {(g.myColor === 'w' ? g.black : g.white).name}</span>
          <span className="t-3">{formatDate(g.playedAt)}</span>
        </button>
      ))}
    </div>
  );
}
