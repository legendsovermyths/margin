import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { curveMonotoneX, line, area } from 'd3-shape';
import { computeStats, measured, puzzleToChesscom, themeLabel } from '@margin/core/trainer/puzzles';
import { addLine, createTree } from '@margin/core/analysis/tree';
import { blindSpotLine, blindSpots, recentGames, type BlindSpot } from '@margin/core/trainer/focus';
import { Button, Empty, Section } from '../../design/components';
import { db } from '../../db/schema';
import { formatDate, formatSpent } from '../../lib/format';
import { useBoard } from '../analysis/store';
import { loadRating } from './store';
import type { Rating } from '@margin/core/trainer/glicko2';

export function ProgressView({ onPractise }: { onPractise(theme: string): void }) {
  const attempts = useLiveQuery(() => db.puzzleAttempts.orderBy('at').toArray(), []);
  const dueCount = useLiveQuery(() => db.puzzleReview.where('dueAt').belowOrEqual(Date.now()).count(), []);
  const [rating, setRating] = useState<Rating>();
  const navigate = useNavigate();
  useEffect(() => {
    void loadRating().then(setRating);
  }, [attempts?.length]);
  const bank = useMemo(() => measured(attempts ?? []), [attempts]);
  const stats = useMemo(() => computeStats(bank), [bank]);
  const summaries = useLiveQuery(() => db.gameSummary.toArray(), []);
  const spots = useMemo(() => blindSpots(summaries ?? [], attempts ?? [], Date.now()), [summaries, attempts]);
  const games = recentGames(summaries ?? []).length;
  const misses = useMemo(() => [...(attempts ?? [])].filter((a) => !a.solved).reverse().slice(0, 12), [attempts]);

  if (!attempts) return null;
  if (!attempts.length && !spots.length)
    return (
      <div className="tt-progress">
        <Empty title="No puzzles yet">Solve a few puzzles or review some games, and your rating and blind spots will show up here.</Empty>
      </div>
    );

  const analyse = (row: (typeof attempts)[number]) => {
    const t = createTree(row.puzzle.fen);
    const path = addLine(t, [], row.puzzle.moves);
    useBoard.getState().load(t, { source: { kind: 'scratch', title: `Puzzle ${row.puzzle.id}` }, path: path.slice(0, 1), orientation: row.puzzle.fen.split(' ')[1] === 'w' ? 'black' : 'white' });
    navigate('/analysis');
  };

  return (
    <div className="tt-progress">
      <div className="tt-figures">
        <Figure label="Puzzle rating" value={rating ? String(Math.round(rating.rating)) : '–'} sub={rating ? `≈ chess.com ${puzzleToChesscom(rating.rating)} · ${rating.rd > 110 ? 'provisional' : `±${Math.round(rating.rd * 2)}`}` : ''} big />
        <Figure label="Solved" value={stats.attempts ? `${Math.round(stats.successRate * 100)}%` : '–'} sub={`${stats.solved} of ${stats.attempts}, first tries`} />
        <Figure label="Average solved rating" value={stats.avgSolvedRating ? String(stats.avgSolvedRating) : '–'} sub={stats.performance ? `performance ${stats.performance}` : ''} />
        <Figure label="Average time" value={stats.attempts ? formatSpent(stats.avgTimeMs) : '–'} sub="per puzzle" />
        <Figure label="Best streak" value={String(stats.bestStreak)} sub={`current ${stats.currentStreak}`} />
        <Figure label="Due for review" value={String(dueCount ?? 0)} sub="missed puzzles" />
      </div>

      {stats.ratingHistory.length > 1 && (
        <Section title="Rating" aside={`${stats.ratingHistory.length} rated puzzles`}>
          <RatingChart points={stats.ratingHistory} />
        </Section>
      )}

      {spots.length > 0 && <BlindSpots spots={spots} games={games} onPractise={onPractise} />}

        <Section title="Recent misses">
          {misses.length ? (
            <div className="list">
              {misses.map((m) => (
                <button key={m.id} className="list-row tt-miss" onClick={() => analyse(m)} title="Open in the analysis board">
                  <span className="mono">{m.puzzle.source ? 'your game' : m.puzzleRating}</span>
                  <span className="truncate">{m.themes.filter((t) => !['short', 'long', 'veryLong', 'oneMove', 'advantage', 'crushing', 'middlegame', 'endgame', 'opening'].includes(t)).map(themeLabel).slice(0, 3).join(' · ') || '–'}</span>
                  <span className="t-3">{formatDate(m.at)}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="t-3 list-empty">None</p>
          )}
        </Section>
      <Section title="By theme">
        <div className="tt-theme-table">
          <div className="tt-tr tt-th">
            <span>Theme</span>
            <span className="num">Puzzles</span>
            <span className="num">Solved</span>
            <span className="num">Avg solved rating</span>
            <span className="num">Performance</span>
            <span className="num">Avg time</span>
          </div>
          {stats.themes.map((t) => (
            <div key={t.theme} className="tt-tr">
              <span>{themeLabel(t.theme)}</span>
              <span className="num mono">{t.attempts}</span>
              <span className="num mono">
                <span className="tt-bar" style={{ ['--w' as string]: `${Math.round(t.successRate * 100)}%` }} />
                {Math.round(t.successRate * 100)}%
              </span>
              <span className="num mono">{t.avgSolvedRating ?? '–'}</span>
              <span className={`num mono ${stats.performance && t.attempts >= 6 ? (t.performance >= stats.performance ? 'is-good' : 'is-error') : 't-3'}`}>{t.performance}</span>
              <span className="num mono t-2">{formatSpent(t.avgTimeMs)}</span>
            </div>
          ))}
        </div>
      </Section>
      <p className="t-3 tt-note">
        Ratings use Glicko-2 on the Lichess puzzle scale. The chess.com figures are estimates from published rating comparisons; chess.com does not publish
        a puzzle-rating conversion. Puzzles from your own games and repeats of ones you missed are left out.
      </p>
    </div>
  );
}

function Figure({ label, value, sub, big }: { label: string; value: string; sub?: string; big?: boolean }) {
  return (
    <div className={`figure ${big ? 'is-big' : ''}`}>
      <p className="figure-label t-2">{label}</p>
      <p className="figure-value serif">{value}</p>
      {sub && <p className="figure-sub t-3">{sub}</p>}
    </div>
  );
}

/** Each tactic in puzzles and in your games side by side, costliest first. */
function BlindSpots({ spots, games, onPractise }: { spots: BlindSpot[]; games: number; onPractise(theme: string): void }) {
  const line = blindSpotLine(spots, games);
  return (
    <Section title="Blind spots" aside={games ? `puzzles against your last ${games === 1 ? 'game' : `${games} games`}` : 'review games to compare'}>
      {line && <p className="serif tt-spot-line">{line}</p>}
      <div className="tt-spots">
        <div className="tt-spot tt-th">
          <span>Tactic</span>
          <span className="num">Solved in puzzles</span>
          <span className="num">Missed in games</span>
          <span className="num">Allowed in games</span>
          <span />
        </div>
        {spots.map((s) => (
          <div key={s.theme} className="tt-spot">
            <span>{s.name.charAt(0).toUpperCase() + s.name.slice(1)}</span>
            <span className="num mono">{s.puzzles ? `${s.puzzles.solved} of ${s.puzzles.attempts}` : '–'}</span>
            <span className="num mono">
              {s.trend && s.trend.recent !== s.trend.before && (
                <span className={`tt-trend ${s.trend.recent < s.trend.before ? 'is-good' : 'is-error'}`} title={`${s.trend.recent} in your last ${s.trend.games} games, ${s.trend.before} in the ${s.trend.games} before`}>
                  {s.trend.recent < s.trend.before ? 'fewer' : 'more'}
                </span>
              )}
              {s.inGames ? s.inGames.missed : '–'}
            </span>
            <span className="num mono">{s.inGames ? s.inGames.allowed : '–'}</span>
            <Button size="sm" variant="quiet" onClick={() => onPractise(s.theme)}>
              Practise
            </Button>
          </div>
        ))}
      </div>
    </Section>
  );
}

function RatingChart({ points }: { points: { at: number; rating: number }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(800);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const H = 160;
  const pad = 8;
  const rs = points.map((p) => p.rating);
  const lo = Math.floor((Math.min(...rs) - 20) / 50) * 50;
  const hi = Math.ceil((Math.max(...rs) + 20) / 50) * 50;
  const x = (i: number) => (points.length === 1 ? 0 : (i / (points.length - 1)) * W);
  const y = (r: number) => pad + (H - 2 * pad) * (1 - (r - lo) / (hi - lo || 1));
  const pts = points.map((p, i) => [x(i), y(p.rating)] as [number, number]);
  const d = line().curve(curveMonotoneX)(pts) ?? '';
  const fill = area().curve(curveMonotoneX).y0(H).y1((p) => p[1])(pts) ?? '';
  const ticks = [lo, Math.round((lo + hi) / 2), hi];
  const last = pts[pts.length - 1]!;
  return (
    <div ref={ref} className="tt-chart">
      <svg width={W} height={H} role="img" aria-label="Puzzle rating over time">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={0} x2={W} y1={y(t)} y2={y(t)} stroke="var(--graph-grid)" />
            <text x={4} y={y(t) - 4} className="graph-phase">
              {t}
            </text>
          </g>
        ))}
        <path d={fill} fill="var(--text)" fillOpacity={0.05} />
        <path d={d} fill="none" stroke="var(--text-2)" strokeWidth={1.5} />
        <circle cx={last[0]} cy={last[1]} r={4} fill="var(--accent)" stroke="var(--bg)" strokeWidth={1.5} />
      </svg>
    </div>
  );
}
