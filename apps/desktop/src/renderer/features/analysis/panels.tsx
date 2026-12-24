import { useEffect, useRef, useState } from 'react';
import type { LiveEvent } from '@shared/ipc';
import type { TablebaseCategory, TablebaseResult } from '@margin/core/types';
import { NAGS, isBookmarked, nodeAt, type Path } from '@margin/core/analysis/tree';
import { formatEval } from '@margin/core/maths/winprob';
import { IconBookmark } from '../../design/icons';
import { LineMoves } from './LineMoves';
import { useBoard, useMode, usePreview, useView } from './store';

export function EnginePanel({ ev, fen, threat }: { ev?: LiveEvent; fen: string; threat?: { text?: string; unavailable?: boolean } }) {
  const v = useView();
  const base = useBoard((s) => s.path);
  const pin = usePreview((s) => s.pin);
  const setMode = useMode((s) => s.set);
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
            <div key={l.rank} className="ap-line has-why">
              <span className="ap-line-eval mono">{formatEval(l)}</span>
              <LineMoves fen={fen} pv={l.pvUci} base={base} />
              <button
                className="ap-why"
                title="Explain this move"
                onClick={() => {
                  pin({ base, ucis: l.pvUci.slice(0, 14), at: 1 });
                  setMode('understand');
                }}
              >
                Why?
              </button>
            </div>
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
  const toggleBookmark = useBoard((s) => s.toggleBookmark);
  const setComment = useBoard((s) => s.setComment);
  const node = path.length ? nodeAt(root, path) : undefined;
  const comment = node?.comment ?? '';
  const [text, setText] = useState(comment);
  const key = path.join('/');
  // Typing is saved after a short pause, and at once when the note loses focus or the move changes.
  const typed = useRef<{ text: string; path: Path; timer: ReturnType<typeof setTimeout> }>(undefined);
  const save = useRef(() => {});
  save.current = () => {
    if (!typed.current) return;
    clearTimeout(typed.current.timer);
    const { text: t, path: p } = typed.current;
    typed.current = undefined;
    setComment(t, p);
  };
  useEffect(() => setText(comment), [key, comment]);
  useEffect(() => {
    const flush = () => save.current();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [key]);
  if (!node) return null;
  const marked = isBookmarked(node);
  return (
    <section className="ap-section ap-annot">
      <div className="nag-bar">
        {NAGS.map((n) => (
          <button key={n.nag} className={`nag ${node.nags?.includes(n.nag) ? 'is-on' : ''}`} title={n.label} onClick={() => toggleNag(n.nag)}>
            {n.symbol}
          </button>
        ))}
        <button className={`nag nag-mark ${marked ? 'is-on' : ''}`} title={marked ? 'Remove bookmark (b)' : 'Bookmark this move (b)'} aria-label="Bookmark" aria-pressed={marked} onClick={() => toggleBookmark()}>
          <IconBookmark filled={marked} />
        </button>
        <span className="t-3 nag-hint">Right-drag draws arrows</span>
      </div>
      <textarea
        className="annot-input selectable"
        placeholder={`Note on ${node.san}`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          clearTimeout(typed.current?.timer);
          typed.current = { text: e.target.value, path, timer: setTimeout(() => save.current(), 500) };
        }}
        onBlur={() => save.current()}
        rows={2}
      />
    </section>
  );
}
