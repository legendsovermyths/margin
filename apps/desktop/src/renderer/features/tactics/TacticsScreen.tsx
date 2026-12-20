import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { chessgroundDests } from 'chessops/compat';
import type { PuzzleBankInfo } from '@shared/ipc';
import { LEVELS, THEMES, lichessToChesscom, solverColor, themeLabel, type Puzzle, type ThemeGroup } from '@margin/core/trainer/puzzles';
import { addLine, createTree } from '@margin/core/analysis/tree';
import { tryPositionFromFen } from '@margin/core/chess/position';
import { Button, Kbd, Tabs } from '../../design/components';
import { db } from '../../db/schema';
import { Board } from '../review/Board';
import { useBoard } from '../analysis/store';
import { buildOwnPuzzles, withExtendedLine } from './ownPuzzles';
import { ProgressView } from './ProgressView';
import { recentPuzzleIds, useTrainerConfig } from './store';
import { usePuzzleSession } from './usePuzzleSession';
import { useWhy } from './useWhy';
import '../review/review.css';
import './tactics.css';

type Tab = 'train' | 'progress' | 'review';

export function TacticsScreen() {
  const [tab, setTab] = useState<Tab>('train');
  const due = useLiveQuery(() => db.puzzleReview.where('dueAt').belowOrEqual(Date.now()).count(), []);
  return (
    <div className="tactics-screen">
      <header className="tt-head">
        <h1 className="serif tt-title">Tactics</h1>
        <Tabs
          items={[
            { id: 'train', label: 'Train' },
            { id: 'progress', label: 'Progress' },
            { id: 'review', label: due ? `Review misses (${due})` : 'Review misses' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </header>
      {tab === 'train' && <Trainer mode="train" />}
      {tab === 'progress' && <ProgressView />}
      {tab === 'review' && <Trainer mode="review" />}
    </div>
  );
}

const GROUP_ORDER: ThemeGroup[] = ['Motifs', 'Mates', 'Phases', 'Endgames', 'Goals', 'Length', 'Origin'];

function Trainer({ mode }: { mode: 'train' | 'review' }) {
  const cfg = useTrainerConfig();
  const source = mode === 'review' ? 'review' : cfg.source;
  const session = usePuzzleSession(source);
  const { state } = session;
  const [info, setInfo] = useState<PuzzleBankInfo>();
  const [matchCount, setMatchCount] = useState<number>();
  const [own, setOwn] = useState<Puzzle[]>();
  const [showThemes, setShowThemes] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    void window.margin.tactics.info().then(setInfo);
  }, []);
  useEffect(() => {
    if (source === 'games' && !own) void buildOwnPuzzles().then(setOwn);
  }, [source, own]);

  const range = useMemo<[number, number]>(() => {
    if (cfg.level === 'custom') return cfg.custom;
    const lvl = LEVELS.find((l) => l.id === cfg.level);
    if (lvl) return lvl.range;
    const r = Math.round(state.rating?.rating ?? 1500);
    return [r - 150, r + 150];
  }, [cfg.level, cfg.custom, state.rating?.rating]);

  useEffect(() => {
    if (source !== 'bank') return;
    const t = setTimeout(() => void window.margin.tactics.count({ themes: cfg.themes, minRating: range[0], maxRating: range[1] }).then(setMatchCount), 150);
    return () => clearTimeout(t);
  }, [cfg.themes, range, source]);

  const next = useCallback(async () => {
    session.setLoading();
    if (source === 'review') {
      const dueItem = await db.puzzleReview.where('dueAt').belowOrEqual(Date.now()).first();
      const last = dueItem ? await db.puzzleAttempts.where('puzzleId').equals(dueItem.puzzleId).last() : undefined;
      session.start(last?.puzzle ?? null, { rated: false });
      return;
    }
    if (source === 'games') {
      const pool = own ?? (await buildOwnPuzzles());
      if (!own) setOwn(pool);
      const recent = new Set((await recentPuzzleIds(200)).filter((id) => id.startsWith('g:')));
      const fresh = pool.filter((p) => !recent.has(p.id));
      const pick = (fresh.length ? fresh : pool)[Math.floor(Math.random() * (fresh.length || pool.length))];
      session.start(pick ? await withExtendedLine(pick) : null, { rated: false });
      return;
    }
    const exclude = await recentPuzzleIds();
    const p = await window.margin.tactics.next({ themes: cfg.themes, minRating: range[0], maxRating: range[1], exclude });
    session.start(p, { rated: cfg.rated });
  }, [session, source, own, cfg.themes, cfg.rated, range]);

  const p = state.puzzle;
  const orientation = p ? solverColor(p) : 'white';
  const pos = useMemo(() => tryPositionFromFen(state.fen), [state.fen]);
  const finished = state.status === 'solved' || state.status === 'failed' || state.status === 'revealed';
  const why = useWhy(p, finished);
  // After a wrong move is taken back, the solver tries again.
  const canMove = state.status === 'solving' || (state.status === 'wrong' && !state.wrongShown);

  const onMove = useCallback(
    (from: Key, to: Key) => {
      const expected = p?.moves[state.step];
      const piece = pos?.board.get(from.charCodeAt(0) - 97 + (Number(from[1]) - 1) * 8);
      let promo = '';
      if (piece?.role === 'pawn' && (to[1] === '8' || to[1] === '1')) promo = expected?.startsWith(`${from}${to}`) && expected.length === 5 ? expected[4]! : 'q';
      session.move(`${from}${to}${promo}`);
    },
    [p, state.step, pos, session],
  );

  const movable = useMemo(
    () => (canMove && pos ? { color: orientation, dests: chessgroundDests(pos) as Map<Key, Key[]>, onMove } : undefined),
    [canMove, pos, orientation, onMove],
  );

  const shapes = useMemo<DrawShape[]>(() => (state.hintSquare ? [{ orig: state.hintSquare as Key, brush: 'green' }] : []), [state.hintSquare]);

  // Keyboard: n next, h hint, s solution, r retry.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea') || e.metaKey || e.ctrlKey) return;
      if (e.key === 'n' || (e.key === 'Enter' && finished)) void next();
      else if (e.key === 'h') session.hint();
      else if (e.key === 's') session.reveal();
      else if (e.key === 'r' && finished) session.retry();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, finished, session]);

  // Auto-advance after a clean solve, when enabled.
  useEffect(() => {
    if (!cfg.autoNext || state.status !== 'solved') return;
    const t = setTimeout(() => void next(), 1400);
    return () => clearTimeout(t);
  }, [cfg.autoNext, state.status, next]);

  const openInAnalysis = () => {
    if (!p) return;
    const t = createTree(p.fen);
    const path = addLine(t, [], p.moves);
    useBoard.getState().load(t, { source: { kind: 'scratch', title: `Puzzle ${p.id}` }, path: path.slice(0, 1), orientation });
    navigate('/analysis');
  };

  const rating = state.rating;
  const side = orientation === 'white' ? 'White' : 'Black';
  const themesByGroup = useMemo(() => {
    const counts = new Map(info?.themes.map((t) => [t.id, t.count]) ?? []);
    return GROUP_ORDER.map((g) => ({ group: g, themes: THEMES.filter((t) => t.group === g && (counts.get(t.id) ?? 0) > 0).map((t) => ({ ...t, count: counts.get(t.id)! })) }));
  }, [info]);

  return (
    <div className="tt-train">
      <div className="board-col tt-board">
        <div className="player-line t-2">{p ? (state.status === 'opponent' && state.step === 1 ? 'Opponent to move' : `You play ${side}`) : 'Puzzle'}</div>
        <Board
          fen={state.fen}
          orientation={orientation}
          lastMove={state.lastMove}
          check={pos?.isCheck()}
          shapes={shapes}
          movable={movable}
        />
      </div>

      <aside className="tt-side">
        <section className="tt-rating">
          <div>
            <p className="t-3 tt-label">Puzzle rating</p>
            <p className="tt-rating-value serif">
              {rating ? Math.round(rating.rating) : '–'}
              {state.ratingDelta !== undefined && (
                <span className={`tt-delta mono ${state.ratingDelta >= 0 ? 'is-up' : 'is-down'}`}>
                  {state.ratingDelta >= 0 ? '+' : '−'}
                  {Math.abs(state.ratingDelta)}
                </span>
              )}
            </p>
            <p className="t-3 tt-sub mono">
              {rating ? `≈ chess.com ${lichessToChesscom(rating.rating)}` : ''}
              {rating ? (rating.rd > 110 ? ' · provisional' : ` · ±${Math.round(rating.rd * 2)}`) : ''}
            </p>
          </div>
        </section>

        <section className="tt-status" data-status={state.status}>
          {state.status === 'idle' && <p className="tt-msg">Choose what to train below, then start.</p>}
          {state.status === 'loading' && <p className="tt-msg t-2">Finding a puzzle</p>}
          {state.status === 'empty' && (
            <p className="tt-msg t-2">
              {source === 'review' ? 'No missed puzzles are due. Come back later, or keep training.' : source === 'games' ? 'No puzzles from your games yet. Review some games with your chess.com username set, and positions where you missed a clear best move will appear here.' : 'No puzzles match these filters.'}
            </p>
          )}
          {state.status === 'opponent' && state.step === 1 && <p className="tt-msg t-2">Watch the opponent’s move</p>}
          {(state.status === 'solving' || (state.status === 'opponent' && state.step > 1)) && (
            <p className="tt-msg">
              {state.playedSan.length ? `Correct. Keep going: find the best move for ${side}` : `Find the best move for ${side}`}
            </p>
          )}
          {state.status === 'wrong' && <p className="tt-msg is-error">That’s not it. Try again, or show the solution.</p>}
          {state.status === 'solved' && <p className="tt-msg is-good">Solved{state.elapsedMs ? ` in ${(state.elapsedMs / 1000).toFixed(1)}s` : ''}</p>}
          {state.status === 'failed' && <p className="tt-msg">Finished, but not cleanly: this counts as a miss and will come back for review.</p>}
          {state.status === 'revealed' && <p className="tt-msg">Solution shown. This puzzle will come back for review.</p>}

          {p && finished && (
            <div className="tt-info">
              <p className="mono tt-solution">{state.playedSan.join(' ')}</p>
              {(why.lines.length > 0 || why.checking) && (
                <div className="tt-why">
                  {why.lines.map((l) => (
                    <p key={l}>{l}</p>
                  ))}
                  {why.checking && <p className="t-3">Checking with the engine</p>}
                </div>
              )}
              <p className="t-2">
                {p.source ? (
                  <>From your game{p.source.played ? `, where you played ${p.source.played}` : ''}</>
                ) : (
                  <>
                    Puzzle rating <span className="mono">{p.rating}</span> <span className="t-3">≈ chess.com {lichessToChesscom(p.rating)}</span>
                  </>
                )}
              </p>
              {p.themes.length > 0 && <p className="t-3 tt-themes">{p.themes.map(themeLabel).join(' · ')}</p>}
            </div>
          )}

          <div className="tt-actions">
            {!p || finished || state.status === 'empty' || state.status === 'idle' ? (
              <Button variant="primary" onClick={() => void next()}>
                {p ? 'Next puzzle' : mode === 'review' ? 'Start review' : 'Start'} <Kbd>n</Kbd>
              </Button>
            ) : (
              <>
                <Button size="sm" onClick={session.hint} disabled={!canMove && state.status !== 'wrong'}>
                  Hint <Kbd>h</Kbd>
                </Button>
                <Button size="sm" variant="quiet" onClick={session.reveal}>
                  Show solution <Kbd>s</Kbd>
                </Button>
              </>
            )}
            {p && finished && (
              <>
                <Button size="sm" variant="quiet" onClick={session.retry}>
                  Retry <Kbd>r</Kbd>
                </Button>
                <Button size="sm" variant="quiet" onClick={openInAnalysis}>
                  Analyse
                </Button>
                {p.game && (
                  <Button size="sm" variant="quiet" onClick={() => void window.margin.app.openExternal(`https://lichess.org/${p.game}`)}>
                    Original game
                  </Button>
                )}
                {p.source && (
                  <Button size="sm" variant="quiet" onClick={() => navigate(`/game/${encodeURIComponent(p.source!.gameId)}`)}>
                    Open game
                  </Button>
                )}
              </>
            )}
          </div>
        </section>

        {mode === 'train' && (
          <section className="tt-setup">
            <div className="tt-row">
              <span className="t-3 tt-label">Puzzles</span>
              <div className="tt-chips">
                <button className={`chip ${cfg.source === 'bank' ? 'is-on' : ''}`} onClick={() => cfg.set({ source: 'bank' })}>
                  Puzzle set {info ? `(${Math.round(info.count / 1000)}k)` : ''}
                </button>
                <button className={`chip ${cfg.source === 'games' ? 'is-on' : ''}`} onClick={() => cfg.set({ source: 'games' })}>
                  From my games {own ? `(${own.length})` : ''}
                </button>
              </div>
            </div>
            {cfg.source === 'bank' && (
              <>
                <div className="tt-row">
                  <span className="t-3 tt-label">Level</span>
                  <div className="tt-levels">
                    <button className={`level ${cfg.level === 'match' ? 'is-on' : ''}`} onClick={() => cfg.set({ level: 'match' })}>
                      <span>Match my rating</span>
                      <span className="mono t-3">
                        {range[0]}–{range[1]}
                      </span>
                    </button>
                    {LEVELS.map((l) => (
                      <button key={l.id} className={`level ${cfg.level === l.id ? 'is-on' : ''}`} onClick={() => cfg.set({ level: l.id })}>
                        <span>{l.label}</span>
                        <span className="mono t-3">≈ chess.com {l.id === 'beginner' ? `< ${l.chesscom[1]}` : l.id === 'master' ? `${l.chesscom[0]}+` : `${l.chesscom[0]}–${l.chesscom[1]}`}</span>
                      </button>
                    ))}
                    <button className={`level ${cfg.level === 'custom' ? 'is-on' : ''}`} onClick={() => cfg.set({ level: 'custom' })}>
                      <span>Custom</span>
                      {cfg.level === 'custom' ? (
                        <span className="tt-custom" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="number"
                            className="field-input mono"
                            value={cfg.custom[0]}
                            step={50}
                            onChange={(e) => cfg.set({ custom: [Number(e.target.value) || 0, cfg.custom[1]] })}
                          />
                          –
                          <input
                            type="number"
                            className="field-input mono"
                            value={cfg.custom[1]}
                            step={50}
                            onChange={(e) => cfg.set({ custom: [cfg.custom[0], Number(e.target.value) || 0] })}
                          />
                        </span>
                      ) : (
                        <span className="mono t-3">any range</span>
                      )}
                    </button>
                  </div>
                </div>
                <div className="tt-row">
                  <span className="t-3 tt-label">Themes</span>
                  <div className="tt-chips">
                    <button className={`chip ${cfg.themes.length === 0 ? 'is-on' : ''}`} onClick={() => cfg.set({ themes: [] })}>
                      Any
                    </button>
                    {cfg.themes.map((t) => (
                      <button key={t} className="chip is-on" onClick={() => cfg.set({ themes: cfg.themes.filter((x) => x !== t) })} title="Remove">
                        {themeLabel(t)} ×
                      </button>
                    ))}
                    <button className="chip" onClick={() => setShowThemes((v) => !v)}>
                      {showThemes ? 'Done' : 'Choose themes'}
                    </button>
                  </div>
                </div>
                {showThemes && (
                  <div className="tt-theme-picker">
                    {themesByGroup.map(({ group, themes }) =>
                      themes.length ? (
                        <div key={group} className="tt-theme-group">
                          <p className="t-3 tt-group">{group}</p>
                          <div className="tt-chips">
                            {themes.map((t) => {
                              const on = cfg.themes.includes(t.id);
                              return (
                                <button
                                  key={t.id}
                                  className={`chip ${on ? 'is-on' : ''}`}
                                  onClick={() => cfg.set({ themes: on ? cfg.themes.filter((x) => x !== t.id) : [...cfg.themes, t.id] })}
                                >
                                  {t.label} <span className="mono t-3">{t.count >= 1000 ? `${Math.round(t.count / 1000)}k` : t.count}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : null,
                    )}
                  </div>
                )}
                <div className="tt-row tt-row-inline">
                  <button className={`chip ${cfg.rated ? 'is-on' : ''}`} onClick={() => cfg.set({ rated: !cfg.rated })}>
                    {cfg.rated ? 'Rated' : 'Casual (unrated)'}
                  </button>
                  <button className={`chip ${cfg.autoNext ? 'is-on' : ''}`} onClick={() => cfg.set({ autoNext: !cfg.autoNext })}>
                    Auto next
                  </button>
                  <span className="t-3 mono tt-count">{matchCount === undefined ? '' : `${matchCount.toLocaleString()} puzzles match`}</span>
                </div>
              </>
            )}
            {cfg.source === 'games' && <p className="t-3 tt-note">Positions from your reviewed games where you played a Mistake, Blunder or Miss and one move was clearly best. Unrated.</p>}
          </section>
        )}
        {mode === 'review' && (
          <p className="t-3 tt-note">
            Missed puzzles come back after 1, 3, 7, 14 and 30 days. Solve one cleanly to move it to the next interval; miss it and it starts again.
          </p>
        )}
      </aside>
    </div>
  );
}
