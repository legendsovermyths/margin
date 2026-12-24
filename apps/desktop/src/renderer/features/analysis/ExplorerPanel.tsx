import { useState, type ReactNode } from 'react';
import type { ExplorerResponse } from '@shared/ipc';
import { MY_TIMES, RATING_BANDS, SPEEDS, toggled } from '@margin/core/openings/filters';
import { ENOUGH_GAMES, countsText, noGamesText, scorePct, type MyGames, type MyMoves } from '@margin/core/openings/myGames';
import { formatDate } from '../../lib/format';
import { useBoard, useView } from './store';

function pct(n: number, total: number) {
  return total ? Math.round((n / total) * 100) : 0;
}

function ResultBar({ white, draws, black }: { white: number; draws: number; black: number }) {
  const t = white + draws + black;
  const w = pct(white, t);
  const d = pct(draws, t);
  const b = 100 - w - d;
  return (
    <span className="rbar" title={`White ${w}% · Draw ${d}% · Black ${b}%`}>
      <span className="rbar-w" style={{ width: `${w}%` }}>
        {w >= 14 ? `${w}%` : ''}
      </span>
      <span className="rbar-d" style={{ width: `${d}%` }}>
        {d >= 14 ? `${d}%` : ''}
      </span>
      <span className="rbar-b" style={{ width: `${b}%` }}>
        {b >= 14 ? `${b}%` : ''}
      </span>
    </span>
  );
}

function compact(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(n);
}

/** What was played from here: by masters, on Lichess, or in your own games. */
export function ExplorerPanel({
  data,
  mine,
  onHover,
  onOpenGame,
}: {
  data: ExplorerResponse | 'loading' | undefined;
  mine: MyGames | 'failed' | undefined;
  onHover(uci?: string): void;
  onOpenGame(id: string, ply: number): void;
}) {
  const v = useView();
  const [filtering, setFiltering] = useState(false);
  const db = v.myGames ? 'mine' : v.explorerDb;
  const tab = (id: typeof db, label: string) => (
    <button className={`ap-num ${db === id ? 'is-on' : ''}`} aria-pressed={db === id} onClick={() => v.set(id === 'mine' ? { myGames: true } : { myGames: false, explorerDb: id })}>
      {label}
    </button>
  );
  return (
    <section className="ap-section">
      <header className="ap-head">
        <h3 className="ap-title">Openings</h3>
        {db !== 'masters' && (
          <button className="ex-filter" aria-expanded={filtering} onClick={() => setFiltering(!filtering)}>
            {db === 'mine' && v.myTime !== 'all' ? MY_TIMES.find((t) => t.id === v.myTime)?.label : 'Filter'}
          </button>
        )}
        <span className="ap-controls">
          {tab('masters', 'Masters')}
          {tab('lichess', 'Lichess')}
          {tab('mine', 'My games')}
        </span>
      </header>
      {filtering && db === 'mine' && (
        <Filter label="Time">
          {MY_TIMES.map((t) => (
            <Pick key={t.id} on={v.myTime === t.id} onClick={() => v.set({ myTime: t.id })}>
              {t.label}
            </Pick>
          ))}
        </Filter>
      )}
      {filtering && db === 'lichess' && (
        <>
          <Filter label="Time">
            {SPEEDS.map((s) => (
              <Pick key={s} on={v.lichessSpeeds.includes(s)} onClick={() => v.set({ lichessSpeeds: toggled(v.lichessSpeeds, s) })}>
                {`${s[0]!.toUpperCase()}${s.slice(1)}`}
              </Pick>
            ))}
          </Filter>
          <Filter label="Rating">
            {RATING_BANDS.map((b) => (
              <Pick key={b.id} on={v.lichessRatings.includes(b.id)} onClick={() => v.set({ lichessRatings: toggled(v.lichessRatings, b.id) })}>
                {b.label}
              </Pick>
            ))}
          </Filter>
        </>
      )}
      {db === 'mine' ? <Mine data={mine} onHover={onHover} onOpenGame={onOpenGame} /> : <Database data={data} onHover={onHover} />}
    </section>
  );
}

function Filter({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ex-filters" role="group" aria-label={label}>
      <span className="t-3">{label}</span>
      {children}
    </div>
  );
}

function Pick({ on, onClick, children }: { on: boolean; onClick(): void; children: string }) {
  return (
    <button className={`ap-num ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

function Mine({ data, onHover, onOpenGame }: { data: MyGames | 'failed' | undefined; onHover(uci?: string): void; onOpenGame(id: string, ply: number): void }) {
  const time = useView((v) => v.myTime);
  if (!data) return <p className="t-3 ap-empty">Loading</p>;
  if (data === 'failed') return <p className="t-3 ap-empty">Your games could not be read</p>;
  const none = noGamesText(data, time);
  if (none) return <p className="t-3 ap-empty">{none}</p>;
  return (
    <>
      <Moves title="You played" moves={data.yours} onHover={onHover} />
      <Moves title="Played against you" moves={data.theirs} onHover={onHover} />
      <div className="ex-games">
        <p className="t-3 ex-games-title">Latest</p>
        {data.recent.map((g) => (
          <button key={g.id} className="ex-game ex-mine-game" onClick={() => onOpenGame(g.id, g.ply)} title="Open on this board. Undo brings back what is here now.">
            <span className="mono">{g.san}</span>
            <span className="truncate">{g.opponent}</span>
            <span className="t-3">{g.outcome ? `${g.outcome[0]!.toUpperCase()}${g.outcome.slice(1)}` : ''}</span>
            <span className="mono t-3">{formatDate(g.playedAt)}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/** One side's moves, with how the games went for you. */
function Moves({ title, moves, onHover }: { title: string; moves: MyMoves; onHover(uci?: string): void }) {
  const play = useBoard((s) => s.play);
  if (!moves.games) return null;
  return (
    <div className="ex-table" onMouseLeave={() => onHover(undefined)}>
      <p className="t-3 ex-games-title">
        {title} · {moves.games === 1 ? '1 game' : `${moves.games} games`}
        {moves.games >= ENOUGH_GAMES ? ` · you scored ${scorePct(moves)}%` : ''}
      </p>
      {moves.moves.map((m) => (
        <button key={m.uci} className="ex-row ex-mine" onClick={() => play(m.uci)} onMouseEnter={() => onHover(m.uci)} title={countsText(m)}>
          <span className="mono ex-san">{m.san}</span>
          <span className="mono num t-3">{m.games}</span>
          {m.games >= ENOUGH_GAMES ? (
            <span className="ex-score" aria-label={`You scored ${scorePct(m)}%`}>
              <span className="ex-score-bar">
                <span style={{ width: `${scorePct(m)}%` }} />
              </span>
              <span className="mono num t-2">{scorePct(m)}%</span>
            </span>
          ) : (
            <span className="t-2 truncate">{countsText(m)}</span>
          )}
          <span className="ex-mistakes" title={m.mistakes ? `A mistake in ${m.mistakes} of ${m.reviewed} reviewed ${m.reviewed === 1 ? 'game' : 'games'}` : undefined}>
            {m.mistakes ? `${m.mistakes} ${m.mistakes === 1 ? 'mistake' : 'mistakes'}` : ''}
          </span>
        </button>
      ))}
    </div>
  );
}

function Database({ data, onHover }: { data: ExplorerResponse | 'loading' | undefined; onHover(uci?: string): void }) {
  const v = useView();
  const play = useBoard((s) => s.play);
  const total = data && data !== 'loading' && data.status === 'ok' ? data.result.white + data.result.draws + data.result.black : 0;
  return (
    <>
    {data === 'loading' || data === undefined ? (
      <p className="t-3 ap-empty">Loading</p>
    ) : data.status === 'needs-token' ? (
      <p className="t-2 ap-empty">
        The Lichess players database needs a free Lichess API token. Add one in Settings → Analysis.
      </p>
    ) : data.status === 'error' ? (
      <p className="t-3 ap-empty">Explorer unavailable: {data.message}</p>
    ) : !data.result.moves.length ? (
      <p className="t-3 ap-empty">No {v.explorerDb === 'masters' ? 'master' : 'Lichess'} games from this position</p>
    ) : (
      <>
        <div className="ex-table" onMouseLeave={() => onHover(undefined)}>
          {data.result.moves.map((m) => {
            const n = m.white + m.draws + m.black;
            return (
              <button key={m.uci} className="ex-row" onClick={() => play(m.uci)} onMouseEnter={() => onHover(m.uci)} title={m.opening?.name}>
                <span className="mono ex-san">{m.san}</span>
                <span className="mono num t-2">{pct(n, total)}%</span>
                <span className="mono num t-3">{compact(n)}</span>
                <ResultBar white={m.white} draws={m.draws} black={m.black} />
              </button>
            );
          })}
          <div className="ex-row ex-total">
            <span className="t-3">Total</span>
            <span />
            <span className="mono num t-3">{compact(total)}</span>
            <ResultBar white={data.result.white} draws={data.result.draws} black={data.result.black} />
          </div>
        </div>
        {data.result.topGames.length > 0 && (
          <div className="ex-games">
            <p className="t-3 ex-games-title">Top games</p>
            {data.result.topGames.map((g) => (
              <button key={g.id} className="ex-game" onClick={() => void window.margin.app.openExternal(`https://lichess.org/${g.id}`)}>
                <span className="truncate">
                  {g.white} <span className="t-3 mono">{g.whiteRating}</span> – {g.black} <span className="t-3 mono">{g.blackRating}</span>
                </span>
                <span className="mono t-3">{g.winner === 'white' ? '1–0' : g.winner === 'black' ? '0–1' : '½–½'}</span>
                <span className="mono t-3">{g.year}</span>
              </button>
            ))}
          </div>
        )}
      </>
    )}
    </>
  );
}
