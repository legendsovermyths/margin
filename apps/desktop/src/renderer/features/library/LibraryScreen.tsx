import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { Color, Game, TimeClass } from '@margin/core/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import { db } from '../../db/schema';
import { Button, Choice, Empty, Sheet, TextField } from '../../design/components';
import { useAnalysis } from '../../analysis/manager';
import { useApp } from '../../lib/appState';
import { OUTCOME_LABEL, capitalise, formatDate, formatPct, formatTc, outcomeFor, type Outcome } from '../../lib/format';
import { importChessCom, importPgnText, type ImportReport } from './importer';
import './library.css';

type TimeFilter = 'all' | TimeClass;
type ResultFilter = 'all' | Outcome;
type ColorFilter = 'all' | Color;
type StatusFilter = 'all' | 'analysed' | 'pending';
type Range = '3' | '12' | 'all';

const ROW_H = 44;

export function LibraryScreen() {
  const games = useLiveQuery(() => db.games.orderBy('playedAt').reverse().toArray(), []);
  const summaries = useLiveQuery(async () => new Map((await db.gameSummary.toArray()).map((s) => [s.gameId, s])), []);
  const [time, setTime] = useState<TimeFilter>('all');
  const [result, setResult] = useState<ResultFilter>('all');
  const [color, setColor] = useState<ColorFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const enqueue = useAnalysis((s) => s.enqueue);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (games ?? []).filter((g) => {
      if (time !== 'all' && g.timeClass !== time && !(time === 'classical' && g.timeClass === 'daily')) return false;
      if (result !== 'all' && outcomeFor(g, g.myColor) !== result) return false;
      if (color !== 'all' && g.myColor !== color) return false;
      if (status === 'analysed' && !g.analysedAt) return false;
      if (status === 'pending' && g.analysedAt) return false;
      if (q) {
        const s = summaries?.get(g.id);
        const hay = `${g.white.name} ${g.black.name} ${s?.opening ?? ''} ${s?.eco ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [games, summaries, time, result, color, status, query]);

  // The first start after an update may have to index the games.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 800);
    return () => clearTimeout(t);
  }, []);

  const unanalysed = filtered.filter((g) => !g.analysedAt);

  return (
    <div className="library">
      <aside className="library-side">
        <ImportPanel />
        <div className="library-filters">
          <TextField placeholder="Opponent or opening" value={query} onChange={(e) => setQuery(e.target.value)} label="Search" />
          <Choice
            label="Time control"
            value={time}
            onChange={setTime}
            items={[
              { id: 'all', label: 'All' },
              { id: 'bullet', label: 'Bullet' },
              { id: 'blitz', label: 'Blitz' },
              { id: 'rapid', label: 'Rapid' },
              { id: 'classical', label: 'Slow' },
            ]}
          />
          <Choice
            label="Result"
            value={result}
            onChange={setResult}
            items={[
              { id: 'all', label: 'All' },
              { id: 'win', label: 'Won' },
              { id: 'draw', label: 'Drawn' },
              { id: 'loss', label: 'Lost' },
            ]}
          />
          <Choice
            label="Played as"
            value={color}
            onChange={setColor}
            items={[
              { id: 'all', label: 'Either' },
              { id: 'w', label: 'White' },
              { id: 'b', label: 'Black' },
            ]}
          />
          <Choice
            label="Analysis"
            value={status}
            onChange={setStatus}
            items={[
              { id: 'all', label: 'All' },
              { id: 'analysed', label: 'Reviewed' },
              { id: 'pending', label: 'Not yet' },
            ]}
          />
        </div>
      </aside>
      <section className="library-main">
        <header className="library-head">
          <div>
            <h1 className="library-title serif">Library</h1>
            <p className="t-3 library-count">
              {games === undefined ? (slow ? 'Opening your library' : '') : filtered.length === games.length ? `${games.length} ${games.length === 1 ? 'game' : 'games'}` : `${filtered.length} of ${games.length} games`}
            </p>
          </div>
          {unanalysed.length > 0 && (
            <Button onClick={() => enqueue(unanalysed.map((g) => g.id))}>
              Review {unanalysed.length} {unanalysed.length === 1 ? 'game' : 'games'}
            </Button>
          )}
        </header>
        {games && games.length === 0 ? (
          <div className="library-empty">
            <Empty title="No games yet">
              Import your games with your chess.com username, or paste PGN. Margin keeps everything on this Mac and reviews each game with Stockfish.
            </Empty>
          </div>
        ) : (
          <GameList games={filtered} summaries={summaries} />
        )}
      </section>
    </div>
  );
}

function ImportPanel() {
  const settings = useApp((s) => s.settings);
  const update = useApp((s) => s.update);
  const [username, setUsername] = useState(settings?.chesscomUsername ?? '');
  const [range, setRange] = useState<Range>('3');
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<string>();
  const [error, setError] = useState<string>();
  const [pgnOpen, setPgnOpen] = useState(false);

  const run = async () => {
    const u = username.trim();
    if (!/^[A-Za-z0-9_-]{2,50}$/.test(u)) {
      setError('Enter a chess.com username');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      if (settings?.chesscomUsername !== u) await update({ chesscomUsername: u });
      const months = range === 'all' ? 10_000 : Number(range);
      const r = await importChessCom(u, months, (d, t, label) => setLine(`Fetching ${label} · ${d + 1 > t ? t : d + 1} of ${t}`));
      setLine(describe(r));
    } catch (e) {
      setError((e as Error).message);
      setLine(undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="import">
      <h2 className="import-title serif">Import</h2>
      <form
        className="import-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <TextField label="chess.com username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" disabled={busy} />
        <Choice
          label="Range"
          value={range}
          onChange={setRange}
          items={[
            { id: '3', label: '3 months' },
            { id: '12', label: '1 year' },
            { id: 'all', label: 'Everything' },
          ]}
        />
        <div className="import-actions">
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Importing' : 'Import games'}
          </Button>
          <Button type="button" variant="quiet" onClick={() => setPgnOpen(true)}>
            Paste PGN
          </Button>
        </div>
      </form>
      {(line || error) && <p className={`import-status ${error ? 'is-error' : ''}`}>{error ?? line}</p>}
      <PgnSheet open={pgnOpen} onClose={() => setPgnOpen(false)} onDone={(r) => setLine(describe(r))} myUsername={settings?.chesscomUsername} />
    </div>
  );
}

function describe(r: ImportReport): string {
  const parts = [`${r.added} new ${r.added === 1 ? 'game' : 'games'}`];
  if (r.skipped) parts.push(`${r.skipped} skipped`);
  if (r.errors.length) parts.push(`${r.errors.length} with problems`);
  return parts.join(' · ');
}

function PgnSheet({ open, onClose, onDone, myUsername }: { open: boolean; onClose(): void; onDone(r: ImportReport): void; myUsername?: string }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const submit = async () => {
    const r = await importPgnText(text, myUsername);
    if (!r.added && r.errors.length) {
      setError(r.errors[0]);
      return;
    }
    onDone(r);
    setText('');
    setError(undefined);
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Paste PGN"
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!text.trim()} onClick={() => void submit()}>
            Add to library
          </Button>
        </>
      }
    >
      <textarea
        className="pgn-input mono selectable"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'[Event "Casual game"]\n[White "…"]\n[Black "…"]\n\n1. e4 e5 2. Nf3 Nc6 …'}
        spellCheck={false}
      />
      <p className={`t-3 pgn-hint ${error ? 'is-error' : ''}`}>{error ?? 'One or many games. Clock comments like [%clk 0:02:58] are read for time analysis.'}</p>
    </Sheet>
  );
}

function GameList({ games, summaries }: { games: Game[]; summaries?: Map<string, GameSummary> }) {
  const parent = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: games.length, getScrollElement: () => parent.current, estimateSize: () => ROW_H, overscan: 12 });
  return (
    <div className="game-list">
      <div className="game-row game-row-head">
        <span>Date</span>
        <span>Opponent</span>
        <span>Result</span>
        <span>Time</span>
        <span>Opening</span>
        <span className="num">Accuracy</span>
        <span />
      </div>
      <div className="game-scroll" ref={parent}>
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((it) => {
            const g = games[it.index]!;
            return (
              <div key={g.id} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${it.start}px)` }}>
                <GameRow game={g} summary={summaries?.get(g.id)} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function GameRow({ game, summary }: { game: Game; summary?: GameSummary }) {
  const navigate = useNavigate();
  const enqueue = useAnalysis((s) => s.enqueue);
  const isCurrent = useAnalysis((s) => s.currentId === game.id);
  const overall = useAnalysis((s) => (s.currentId === game.id ? s.progress?.overall : undefined));
  const queued = useAnalysis((s) => s.queue.includes(game.id));
  const failed = useAnalysis((s) => s.errors[game.id]);
  const me = game.myColor;
  const opp = me === 'w' ? game.black : me === 'b' ? game.white : undefined;
  const outcome = outcomeFor(game, me);
  const acc = me ? summary?.accuracy[me] : undefined;

  return (
    <div
      className="game-row"
      role="button"
      tabIndex={0}
      onClick={() => navigate(`/game/${encodeURIComponent(game.id)}`)}
      onKeyDown={(e) => e.key === 'Enter' && navigate(`/game/${encodeURIComponent(game.id)}`)}
    >
      <span className="mono t-2">{formatDate(game.playedAt)}</span>
      <span className="game-opp">
        {me && <span className={`side-chip side-${me}`} title={me === 'w' ? 'You played White' : 'You played Black'} />}
        {opp ? (
          <>
            <span className="truncate">{opp.name}</span>
            {opp.rating && <span className="mono t-3">{opp.rating}</span>}
          </>
        ) : (
          <span className="truncate">
            {game.white.name} <span className="t-3">–</span> {game.black.name}
          </span>
        )}
      </span>
      <span className={`outcome outcome-${outcome}`}>{me ? OUTCOME_LABEL[outcome] : game.result}</span>
      <span className="t-2">
        {game.timeClass === 'unknown' ? '' : capitalise(game.timeClass)} <span className="mono t-3">{formatTc(game.timeControl)}</span>
      </span>
      <span className="truncate t-2">{summary?.opening ?? (game.analysedAt ? '' : '')}</span>
      <span className="num mono">
        {acc !== undefined ? formatPct(acc) : summary && !me ? `${formatPct(summary.accuracy.w)} / ${formatPct(summary.accuracy.b)}` : <span className="t-3">–</span>}
      </span>
      <span className="game-status">
        {isCurrent ? (
          <span className="t-2 mono">{Math.round((overall ?? 0) * 100)}%</span>
        ) : queued ? (
          <span className="t-3">Queued</span>
        ) : failed ? (
          <span className="is-error" title={failed}>
            Failed
          </span>
        ) : !game.analysedAt ? (
          <button
            className="row-action"
            onClick={(e) => {
              e.stopPropagation();
              enqueue([game.id]);
            }}
          >
            Review
          </button>
        ) : null}
      </span>
    </div>
  );
}
