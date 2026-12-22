import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { PuzzleBankInfo } from '@shared/ipc';
import { LEVELS, THEMES, matchRange, puzzleToChesscom, themeLabel, type Puzzle, type ThemeGroup } from '@margin/core/trainer/puzzles';
import { Button, Kbd } from '../../design/components';
import { db } from '../../db/schema';
import { PuzzleBoard, PuzzlePanel, sideLine, usePuzzleKeys } from './PuzzleView';
import { buildOwnPuzzles, recentPuzzleIds, useTrainerConfig, withExtendedLine } from './store';
import { usePuzzle } from './usePuzzle';

const GROUP_ORDER: ThemeGroup[] = ['Motifs', 'Mates', 'Phases', 'Endgames', 'Goals', 'Length', 'Origin'];

const EMPTY = {
  bank: 'No puzzles match these filters.',
  games: 'No puzzles from your games yet. Review some games with your chess.com username set, and positions where you missed a clear best move will appear here.',
  review: 'No missed puzzles are due. Come back later, or keep training.',
};

/** Puzzles of your own choosing: a level and themes, your games, or the ones you missed. */
export function PracticeView() {
  const cfg = useTrainerConfig();
  const [missed, setMissed] = useState(false);
  const source = missed ? 'review' : cfg.source;
  const due = useLiveQuery(() => db.puzzleReview.where('dueAt').belowOrEqual(Date.now()).count(), []);
  const { state, session } = usePuzzle();
  const [info, setInfo] = useState<PuzzleBankInfo>();
  const [matchCount, setMatchCount] = useState<number>();
  const [own, setOwn] = useState<Puzzle[]>();
  const [showThemes, setShowThemes] = useState(false);

  const choose = (s: 'bank' | 'games' | 'review') => {
    setMissed(s === 'review');
    if (s !== 'review') cfg.set({ source: s });
    session.reset();
  };

  useEffect(() => {
    void window.margin.tactics.info().then(setInfo);
  }, []);
  useEffect(() => {
    if (source === 'games' && !own) void buildOwnPuzzles().then(setOwn);
  }, [source, own]);

  const range = useMemo<[number, number]>(() => {
    if (cfg.level === 'custom') return cfg.custom;
    return LEVELS.find((l) => l.id === cfg.level)?.range ?? matchRange(state.rating?.rating ?? 1500);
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
      session.start(last?.puzzle ?? null, { source, rated: false });
      return;
    }
    if (source === 'games') {
      const pool = own ?? (await buildOwnPuzzles());
      if (!own) setOwn(pool);
      const recent = new Set((await db.puzzleAttempts.orderBy('at').reverse().limit(200).toArray()).map((a) => a.puzzleId));
      const fresh = pool.filter((p) => !recent.has(p.id));
      const from = fresh.length ? fresh : pool;
      const pick = from[Math.floor(Math.random() * from.length)];
      session.start(pick ? await withExtendedLine(pick) : null, { source, rated: false });
      return;
    }
    const exclude = await recentPuzzleIds();
    session.start(await window.margin.tactics.next({ themes: cfg.themes, minRating: range[0], maxRating: range[1], exclude }), { source, rated: cfg.rated });
  }, [session, source, own, cfg.themes, cfg.rated, range]);
  usePuzzleKeys(state, session, next);

  // Auto-advance after a clean solve, when enabled.
  useEffect(() => {
    if (!cfg.autoNext || state.status !== 'solved') return;
    const t = setTimeout(() => void next(), 1400);
    return () => clearTimeout(t);
  }, [cfg.autoNext, state.status, next]);

  const rating = state.rating;
  const themesByGroup = useMemo(() => {
    const counts = new Map(info?.themes.map((t) => [t.id, t.count]) ?? []);
    return GROUP_ORDER.map((g) => ({ group: g, themes: THEMES.filter((t) => t.group === g && (counts.get(t.id) ?? 0) > 0).map((t) => ({ ...t, count: counts.get(t.id)! })) }));
  }, [info]);

  return (
    <div className="tt-train">
      <div className="board-col tt-board">
        <div className="player-line t-2">{sideLine(state)}</div>
        <PuzzleBoard state={state} session={session} />
      </div>

      <aside className="tt-side">
        <section className="tt-rating">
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
            {rating ? `≈ chess.com ${puzzleToChesscom(rating.rating)}` : ''}
            {rating ? (rating.rd > 110 ? ' · provisional' : ` · ±${Math.round(rating.rd * 2)}`) : ''}
          </p>
        </section>

        {state.puzzle ? (
          <PuzzlePanel state={state} session={session} onNext={() => void next()} />
        ) : (
          <section className="tt-status" data-status={state.status}>
            <p className={`tt-msg ${state.status === 'idle' ? '' : 't-2'}`}>
              {state.status === 'loading' ? 'Finding a puzzle' : state.status === 'empty' ? EMPTY[source] : 'Choose what to practise, then start.'}
            </p>
            <div className="tt-actions">
              <Button variant="primary" onClick={() => void next()}>
                Start <Kbd>n</Kbd>
              </Button>
            </div>
          </section>
        )}

          <section className="tt-setup">
            <div className="tt-row">
              <span className="t-3 tt-label">Puzzles</span>
              <div className="tt-chips">
                <button className={`chip ${source === 'bank' ? 'is-on' : ''}`} onClick={() => choose('bank')}>
                  Puzzle set {info ? `(${Math.round(info.count / 1000)}k)` : ''}
                </button>
                <button className={`chip ${source === 'games' ? 'is-on' : ''}`} onClick={() => choose('games')}>
                  From my games {own ? `(${own.length})` : ''}
                </button>
                <button className={`chip ${source === 'review' ? 'is-on' : ''}`} onClick={() => choose('review')}>
                  Missed {due ? `(${due})` : ''}
                </button>
              </div>
            </div>
            {source === 'bank' && (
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
            {source === 'review' && (
              <p className="t-3 tt-note">Missed puzzles come back after 1, 3, 7, 14 and 30 days. Solve one cleanly to move it to the next interval; miss it and it starts again.</p>
            )}
            {source === 'games' && <p className="t-3 tt-note">Positions from your reviewed games where you played a Mistake, Blunder or Miss and one move was clearly best. Unrated.</p>}
          </section>
      </aside>
    </div>
  );
}
