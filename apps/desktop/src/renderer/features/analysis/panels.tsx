import { useEffect, useState } from 'react';
import type { ExplorerResponse, LiveEvent } from '@shared/ipc';
import type { TablebaseCategory, TablebaseResult } from '@margin/core/types';
import { NAGS, nodeAt } from '@margin/core/analysis/tree';
import { formatEval } from '@margin/core/maths/winprob';
import { numberedLine } from '../../lib/san';
import { useBoard, useView } from './store';

function Toggle({ on, onClick, children, title }: { on: boolean; onClick(): void; children: string; title?: string }) {
  return (
    <button className={`vt ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={onClick} title={title}>
      {children}
    </button>
  );
}

/** One row of switches controlling how much the board shows. */
export function ViewBar() {
  const v = useView();
  return (
    <div className="viewbar" role="toolbar" aria-label="Show on the board">
      <Toggle on={v.engine} onClick={() => v.set({ engine: !v.engine })} title="Live engine (e)">
        Engine
      </Toggle>
      <Toggle on={v.arrows} onClick={() => v.set({ arrows: !v.arrows })} title="Engine arrows">
        Arrows
      </Toggle>
      <Toggle on={v.evalBar} onClick={() => v.set({ evalBar: !v.evalBar })}>
        Eval bar
      </Toggle>
      <Toggle on={v.threat} onClick={() => v.set({ threat: !v.threat })} title="Show the opponent's threat (x)">
        Threat
      </Toggle>
      <Toggle on={v.explorer} onClick={() => v.set({ explorer: !v.explorer })}>
        Explorer
      </Toggle>
      <Toggle on={v.tablebase} onClick={() => v.set({ tablebase: !v.tablebase })}>
        Tablebase
      </Toggle>
      <Toggle on={v.comments} onClick={() => v.set({ comments: !v.comments })}>
        Notes
      </Toggle>
      <Toggle on={v.coordinates} onClick={() => v.set({ coordinates: !v.coordinates })}>
        Coordinates
      </Toggle>
    </div>
  );
}

export function EnginePanel({ ev, fen, threat }: { ev?: LiveEvent; fen: string; threat?: { text?: string; unavailable?: boolean } }) {
  const v = useView();
  const playLine = useBoard((s) => s.playLine);
  return (
    <section className="ap-section">
      <header className="ap-head">
        <h3 className="ap-title">Engine</h3>
        <span className="ap-meta mono t-3">
          {ev ? `depth ${ev.depth}${ev.nps ? ` · ${(ev.nps / 1e6).toFixed(1)}M nps` : ''}${ev.done && !ev.terminal ? ' · stopped' : ''}` : 'thinking'}
        </span>
        <span className="ap-controls">
          <span className="t-3">Lines</span>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={`ap-num ${v.lines === n ? 'is-on' : ''}`} onClick={() => v.set({ lines: n })}>
              {n}
            </button>
          ))}
          <span className="t-3">Depth</span>
          {[
            [0, '∞'],
            [20, '20'],
            [30, '30'],
          ].map(([d, l]) => (
            <button key={d} className={`ap-num ${v.depthCap === d ? 'is-on' : ''}`} onClick={() => v.set({ depthCap: d as number })}>
              {l}
            </button>
          ))}
        </span>
      </header>
      {ev?.terminal ? (
        <p className="t-2 ap-empty">{ev.terminal === 'checkmate' ? 'Checkmate' : ev.terminal === 'stalemate' ? 'Stalemate' : 'Draw by insufficient material'}</p>
      ) : (
        <div className="ap-lines">
          {(ev?.lines ?? []).map((l) => (
            <button key={l.rank} className="ap-line" onClick={() => playLine(l.pvUci.slice(0, 1))} title="Play this move (click), the line with Shift">
              <span className="ap-line-eval mono">{formatEval(l)}</span>
              <span
                className="ap-line-moves mono"
                onClick={(e) => {
                  if (e.shiftKey) {
                    e.stopPropagation();
                    playLine(l.pvUci.slice(0, 12));
                  }
                }}
              >
                {numberedLine(fen, l.pvUci, 14)}
              </span>
            </button>
          ))}
          {!ev && <p className="t-3 ap-empty">Starting the engine</p>}
        </div>
      )}
      {v.threat && threat && (
        <p className="ap-threat">
          <span className="t-3">Threat</span> {threat.unavailable ? <span className="t-3">none while in check</span> : <span className="mono">{threat.text ?? '…'}</span>}
        </p>
      )}
    </section>
  );
}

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

export function ExplorerPanel({ data, onHover }: { data: ExplorerResponse | 'loading' | undefined; onHover(uci?: string): void }) {
  const v = useView();
  const play = useBoard((s) => s.play);
  const total = data && data !== 'loading' && data.status === 'ok' ? data.result.white + data.result.draws + data.result.black : 0;
  return (
    <section className="ap-section">
      <header className="ap-head">
        <h3 className="ap-title">Openings</h3>
        <span className="ap-controls">
          <button className={`ap-num ${v.explorerDb === 'masters' ? 'is-on' : ''}`} onClick={() => v.set({ explorerDb: 'masters' })}>
            Masters
          </button>
          <button className={`ap-num ${v.explorerDb === 'lichess' ? 'is-on' : ''}`} onClick={() => v.set({ explorerDb: 'lichess' })}>
            Lichess
          </button>
        </span>
      </header>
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
    </section>
  );
}

const TB_LABEL: Record<TablebaseCategory, string> = {
  win: 'Win',
  'cursed-win': 'Win, but 50-move draw',
  'maybe-win': 'Probably win',
  draw: 'Draw',
  unknown: 'Unknown',
  'maybe-loss': 'Probably loss',
  'blessed-loss': 'Loss, but 50-move draw',
  loss: 'Loss',
};

export function TablebasePanel({ data, fen }: { data: TablebaseResult | null | 'loading'; fen: string }) {
  const play = useBoard((s) => s.play);
  const side = fen.split(' ')[1] === 'w' ? 'White' : 'Black';
  return (
    <section className="ap-section">
      <header className="ap-head">
        <h3 className="ap-title">Tablebase</h3>
        <span className="ap-meta t-3">Syzygy, perfect play</span>
      </header>
      {data === 'loading' ? (
        <p className="t-3 ap-empty">Looking up</p>
      ) : !data ? (
        <p className="t-3 ap-empty">Tablebase unavailable (offline?)</p>
      ) : (
        <>
          <p className="ap-verdict">
            {data.checkmate ? 'Checkmate' : data.stalemate ? 'Stalemate' : `${side} to move: ${TB_LABEL[data.category].toLowerCase()}`}
            {data.dtz ? <span className="t-3 mono"> · DTZ {Math.abs(data.dtz)}</span> : null}
            {data.dtm ? <span className="t-3 mono"> · mate in {Math.ceil(Math.abs(data.dtm) / 2)}</span> : null}
          </p>
          <div className="tb-moves">
            {(data.moves ?? []).map((m) => (
              <button key={m.uci} className={`tb-move tb-${m.category}`} onClick={() => play(m.uci)}>
                <span className="mono">{m.san}</span>
                <span className="t-2">{TB_LABEL[m.category]}</span>
                <span className="mono t-3">{m.dtz ? `DTZ ${Math.abs(m.dtz)}` : ''}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function AnnotationPanel() {
  const root = useBoard((s) => s.root);
  const path = useBoard((s) => s.path);
  useBoard((s) => s.version);
  const toggleNag = useBoard((s) => s.toggleNag);
  const setComment = useBoard((s) => s.setComment);
  const node = path.length ? nodeAt(root, path) : undefined;
  const [text, setText] = useState(node?.comment ?? '');
  const key = path.join('/');
  useEffect(() => {
    setText(node?.comment ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!node) return null;
  return (
    <section className="ap-section ap-annot">
      <div className="nag-bar">
        {NAGS.map((n) => (
          <button key={n.nag} className={`nag ${node.nags?.includes(n.nag) ? 'is-on' : ''}`} title={n.label} onClick={() => toggleNag(n.nag)}>
            {n.symbol}
          </button>
        ))}
        <span className="t-3 nag-hint">Right-click drag on the board to draw arrows</span>
      </div>
      <textarea
        className="annot-input selectable"
        placeholder={`Note on ${node.san}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text !== (node.comment ?? '') && setComment(text)}
        rows={2}
      />
    </section>
  );
}
