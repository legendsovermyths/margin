import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { PuzzleBankInfo } from '@shared/ipc';
import { LEVELS, THEMES, puzzleToChesscom, solverColor, themeLabel, type RushKind, type SetTag, type ThemeGroup } from '@margin/core/trainer/puzzles';
import { RUSH_LABEL, RUSH_MISSES, RUSH_THEMES, clock, rushBest } from '@margin/core/trainer/rush';
import { SET_SIZES, currentSet, type PuzzleSet } from '@margin/core/trainer/sets';
import { EMPTY, LEAD, MODES, rangeOf, roundLines, rushLine, type PracticeMode } from '@margin/app/trainer/practice';
import { RushRun, type RushState } from '@margin/app/trainer/rush';
import { Button, Choice, Kbd } from '../../design/components';
import { db } from '../../db/schema';
import { PuzzleBoard, PuzzlePanel, isFinished, sideLine, usePuzzleKeys } from './PuzzleView';
import { practice, useTrainerConfig, type TrainerConfig } from './store';
import { usePuzzle } from './usePuzzle';

const GROUP_ORDER: ThemeGroup[] = ['Motifs', 'Mates', 'Phases', 'Endgames', 'Goals', 'Length', 'Origin'];

/** Training of your own choosing. The side shows either what to practise or the puzzle, never both. */
export function PracticeView() {
  const cfg = useTrainerConfig();
  const { mode } = cfg;
  const { state, session } = usePuzzle();
  const [run] = useState(() => new RushRun(session, practice));
  const rush = useSyncExternalStore(run.subscribe, run.getState);
  useEffect(() => run.dispose, [run]);
  const attempts = useLiveQuery(() => db.puzzleAttempts.orderBy('at').toArray(), []);
  const set = useMemo(() => currentSet(attempts ?? []), [attempts]);
  const playing = useRef<SetTag | undefined>(undefined);

  const back = useCallback(() => {
    run.clear();
    session.reset();
  }, [run, session]);

  const next = useCallback(
    async (o: { newSet?: boolean; fresh?: boolean } = {}) => {
      if (mode === 'rush') return void run.start(cfg.rushKind, cfg.rushTheme || undefined);
      await session.settled;
      session.setLoading();
      const start = o.newSet ? { id: String(Date.now()), size: cfg.setSize, round: 1 } : undefined;
      const pick = await practice.next(mode, cfg, { start, playing: o.fresh ? undefined : playing.current });
      playing.current = pick?.opts.set;
      if (!pick && mode === 'set') session.reset();
      else session.start(pick?.puzzle ?? null, pick?.opts ?? { source: 'bank', rated: false });
    },
    [mode, cfg, run, session],
  );
  // Back to the puzzle you just left.
  useEffect(() => {
    void practice.resume(mode, cfg).then((pick) => {
      if (!pick || session.getState().status !== 'idle') return;
      playing.current = pick.opts.set;
      session.start(pick.puzzle, pick.opts);
    });
    // Only on arriving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const begin = useCallback((newSet = false) => void next({ newSet: newSet || (mode === 'set' && !set), fresh: true }), [next, mode, set]);
  const onNext = useCallback(() => {
    if (rush.status === 'running') return;
    if (state.puzzle) void next();
    else begin();
  }, [rush.status, state.puzzle, next, begin]);
  usePuzzleKeys(state, session, onNext);

  // Auto-advance after a clean solve, when enabled.
  useEffect(() => {
    if (!cfg.autoNext || mode !== 'bank' || state.status !== 'solved') return;
    const t = setTimeout(() => void next(), 1400);
    return () => clearTimeout(t);
  }, [cfg.autoNext, mode, state.status, next]);

  const p = state.puzzle;
  const rating = state.rating;
  const label = MODES.find((m) => m.id === mode)!.label;
  const tag = playing.current;
  const done = set?.rounds.find((r) => r.round === tag?.round)?.done ?? 0;

  return (
    <div className="tt-train">
      <div className="board-col tt-board">
        <div className="player-line t-2">{p ? sideLine(state) : ' '}</div>
        <PuzzleBoard state={state} session={session} />
      </div>

      <aside className="tt-side">
        {rush.status !== 'idle' ? (
          <RushPanel
            rush={rush}
            side={p && (solverColor(p) === 'white' ? 'White' : 'Black')}
            best={rushBest(attempts ?? [], rush.kind, rush.theme, rush.id)}
            onStop={run.stop}
            onAgain={() => begin()}
            onBack={back}
          />
        ) : p ? (
          <>
            <div className="tt-practice-head">
              <p className="t-2">
                {label}
                {mode === 'set' && tag && ` · round ${tag.round}, ${isFinished(state) ? done : done + 1} of ${tag.size}`}
              </p>
              {mode === 'bank' && rating && (
                <p className="mono t-2">
                  {Math.round(rating.rating)}
                  {state.ratingDelta !== undefined && (
                    <span className={`tt-delta ${state.ratingDelta >= 0 ? 'is-up' : 'is-down'}`}>
                      {' '}
                      {state.ratingDelta >= 0 ? '+' : '−'}
                      {Math.abs(state.ratingDelta)}
                    </span>
                  )}
                </p>
              )}
              <Button size="sm" variant="quiet" onClick={back}>
                Change
              </Button>
            </div>
            <PuzzlePanel state={state} session={session} onNext={onNext} quietRating={mode !== 'bank'} />
          </>
        ) : (
          <Setup
            cfg={cfg}
            rating={rating?.rating}
            set={set}
            busy={state.status === 'loading'}
            empty={state.status === 'empty'}
            best={rushBest(attempts ?? [], cfg.rushKind, cfg.rushTheme || undefined)}
            onMode={(m) => (cfg.set({ mode: m }), session.reset())}
            onStart={begin}
          />
        )}
      </aside>
    </div>
  );
}

function RushPanel({ rush, side, best, onStop, onAgain, onBack }: { rush: RushState; side?: string; best?: number; onStop(): void; onAgain(): void; onBack(): void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!rush.endsAt) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [rush.endsAt]);
  const over = rush.status === 'over';
  return (
    <section className="tt-rush" data-status={rush.status}>
      <p className="t-2">
        {RUSH_LABEL[rush.kind]}
        {rush.theme && ` · ${themeLabel(rush.theme).toLowerCase()}`}
      </p>
      <div className="tt-rush-figures">
        <div>
          <p className="tt-rating-value serif">{rush.solved}</p>
          <p className="t-3">solved</p>
        </div>
        {!over && rush.kind !== 'open' && (
          <div>
            <p className="tt-rating-value serif">{clock(rush.endsAt ? Math.max(0, rush.endsAt - now) : Number(rush.kind) * 60_000)}</p>
            <p className="t-3">left</p>
          </div>
        )}
        <div>
          <p className="tt-rating-value serif">
            {rush.misses}</p>
          <p className="t-3">of {RUSH_MISSES} misses</p>
        </div>
      </div>
      <p className="tt-msg">{over ? rushLine(rush.solved, best) : side ? `Best move for ${side}` : 'Finding a puzzle'}</p>
      {over && rush.misses > 0 && <p className="t-2">What you missed comes back over the next days.</p>}
      <div className="tt-actions">
        {over ? (
          <>
            <Button variant="primary" onClick={onAgain}>
              Again <Kbd>n</Kbd>
            </Button>
            <Button variant="quiet" onClick={onBack}>
              Change
            </Button>
          </>
        ) : (
          <Button variant="quiet" onClick={onStop}>
            Stop
          </Button>
        )}
      </div>
    </section>
  );
}

function Setup({
  cfg,
  rating,
  set,
  busy,
  empty,
  best,
  onMode,
  onStart,
}: {
  cfg: TrainerConfig;
  rating?: number;
  set?: PuzzleSet;
  busy: boolean;
  empty: boolean;
  best?: number;
  onMode(m: PracticeMode): void;
  onStart(newSet?: boolean): void;
}) {
  const { mode } = cfg;
  const due = useLiveQuery(() => db.puzzleReview.where('dueAt').belowOrEqual(Date.now()).count(), []);
  const [info, setInfo] = useState<PuzzleBankInfo>();
  const [matchCount, setMatchCount] = useState<number>();
  const [showThemes, setShowThemes] = useState(false);
  const [newSet, setNewSet] = useState(false);
  useEffect(() => {
    void window.margin.tactics.info().then(setInfo);
  }, []);
  const range = useMemo(() => rangeOf(cfg, rating), [cfg, rating]);
  const picksLevel = mode === 'bank' || (mode === 'set' && (!set || newSet));
  useEffect(() => {
    if (!picksLevel) return;
    const t = setTimeout(() => void window.margin.tactics.count({ themes: cfg.themes, minRating: range[0], maxRating: range[1] }).then(setMatchCount), 150);
    return () => clearTimeout(t);
  }, [cfg.themes, range, picksLevel]);

  const themesByGroup = useMemo(() => {
    const counts = new Map(info?.themes.map((t) => [t.id, t.count]) ?? []);
    return GROUP_ORDER.map((g) => ({ group: g, themes: THEMES.filter((t) => t.group === g && (counts.get(t.id) ?? 0) > 0).map((t) => ({ ...t, count: counts.get(t.id)! })) }));
  }, [info]);

  const repeat = mode === 'set' && set && !newSet;
  const round = set?.rounds[set.rounds.length - 1];
  const start = !repeat ? 'Start' : round!.done < set.size ? `Continue round ${round!.round}` : `Start round ${set.next.tag.round}`;

  return (
    <>
      <div className="tt-modes" role="radiogroup" aria-label="What to practise">
        {MODES.map((m) => (
          <button key={m.id} role="radio" aria-checked={mode === m.id} className={`level ${mode === m.id ? 'is-on' : ''}`} onClick={() => onMode(m.id)}>
            <span>
              {m.label}
              {m.id === 'review' && due ? <span className="mono t-3"> {due}</span> : null}
            </span>
            <span className="t-3 tt-mode-about">{m.about}</span>
          </button>
        ))}
      </div>

      <section className="tt-status" data-status={busy ? 'loading' : empty ? 'empty' : 'idle'}>
        <p className="tt-lead t-2">{busy ? 'Finding a puzzle' : empty ? EMPTY[mode] : LEAD[mode]}</p>
        {mode === 'rush' && best !== undefined && <p className="t-2">Your best: {best}</p>}
        {repeat && roundLines(set).map((l) => <p key={l}>{l}</p>)}
        <div className="tt-actions">
          <Button variant="primary" disabled={busy} onClick={() => onStart(newSet)}>
            {start} <Kbd>n</Kbd>
          </Button>
          {mode === 'set' && set && (
            <Button variant="quiet" onClick={() => setNewSet((v) => !v)}>
              {newSet ? 'Keep this set' : 'New set'}
            </Button>
          )}
          {mode === 'bank' && rating && (
            <span className="t-3 mono tt-my-rating">
              rating {Math.round(rating)} ≈ chess.com {puzzleToChesscom(rating)}
            </span>
          )}
        </div>
      </section>

      {mode === 'rush' && (
        <section className="tt-setup">
          <Choice<RushKind> label="Time" value={cfg.rushKind} onChange={(rushKind) => cfg.set({ rushKind })} items={(['3', '5', 'open'] as const).map((id) => ({ id, label: RUSH_LABEL[id] }))} />
          <div className="tt-row">
            <span className="t-3 tt-label">Pattern</span>
            <div className="tt-chips">
              {['', ...RUSH_THEMES].map((t) => (
                <button key={t} className={`chip ${cfg.rushTheme === t ? 'is-on' : ''}`} onClick={() => cfg.set({ rushTheme: t })}>
                  {t ? themeLabel(t) : 'A mix'}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {picksLevel && (
        <section className="tt-setup">
          {mode === 'set' && (
            <Choice label="Puzzles" value={String(cfg.setSize)} onChange={(n) => cfg.set({ setSize: Number(n) })} items={SET_SIZES.map((n) => ({ id: String(n), label: String(n) }))} />
          )}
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
                    <input type="number" className="field-input mono" value={cfg.custom[0]} step={50} onChange={(e) => cfg.set({ custom: [Number(e.target.value) || 0, cfg.custom[1]] })} />
                    –
                    <input type="number" className="field-input mono" value={cfg.custom[1]} step={50} onChange={(e) => cfg.set({ custom: [cfg.custom[0], Number(e.target.value) || 0] })} />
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
                          <button key={t.id} className={`chip ${on ? 'is-on' : ''}`} onClick={() => cfg.set({ themes: on ? cfg.themes.filter((x) => x !== t.id) : [...cfg.themes, t.id] })}>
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
            {mode === 'bank' && (
              <>
                <button className={`chip ${cfg.rated ? 'is-on' : ''}`} onClick={() => cfg.set({ rated: !cfg.rated })}>
                  {cfg.rated ? 'Rated' : 'Casual (unrated)'}
                </button>
                <button className={`chip ${cfg.autoNext ? 'is-on' : ''}`} onClick={() => cfg.set({ autoNext: !cfg.autoNext })}>
                  Auto next
                </button>
              </>
            )}
            <span className="t-3 mono tt-count">{matchCount === undefined ? '' : `${matchCount.toLocaleString()} puzzles match`}</span>
          </div>
        </section>
      )}
    </>
  );
}
