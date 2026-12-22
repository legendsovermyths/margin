import type { GameSummary } from '../pipeline/passes';
import type { MotifKind } from '../tactics/motifs';
import { computeStats, measured, type Attempt } from './puzzles';

/** What a week of training can focus on, how it reads in a sentence, and the motifs that show it in games (none: judged from puzzles alone). */
const FOCUS: Record<string, { name: string; motifs: MotifKind[] }> = {
  hangingPiece: { name: 'hanging pieces', motifs: ['hanging'] },
  fork: { name: 'forks', motifs: ['fork'] },
  pin: { name: 'pins', motifs: ['pin'] },
  discoveredAttack: { name: 'discovered attacks', motifs: ['discovered-attack', 'discovered-check'] },
  skewer: { name: 'skewers', motifs: ['skewer'] },
  mateIn2: { name: 'mates in two', motifs: ['mate', 'mate-threat'] },
  backRankMate: { name: 'back-rank mates', motifs: ['back-rank-mate'] },
  deflection: { name: 'deflections', motifs: [] },
  trappedPiece: { name: 'trapped pieces', motifs: [] },
  capturingDefender: { name: 'taking the defender', motifs: [] },
  intermezzo: { name: 'in-between moves', motifs: [] },
  attraction: { name: 'luring a piece', motifs: [] },
};
const THEMES = Object.keys(FOCUS);

export const focusName = (theme: string): string => FOCUS[theme]?.name ?? theme;

const DAY = 86_400_000;
const RECENT_GAMES = 40;
const HALF_LIFE_DAYS = 21;

/** Monday 00:00, local time, of the week `now` is in. */
export function weekStart(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

type FocusAttempt = Attempt & { source: string };

/**
 * The week's focus: what costs you most, from tactics missed and allowed in
 * recent games and from how you do on each theme in puzzles. It is settled
 * once a week's training has begun, so progress on it can be seen, and last
 * week's focus steps back unless it is still clearly the worst.
 */
export function weeklyFocus(summaries: readonly GameSummary[], attempts: readonly FocusAttempt[], now: number): string {
  const start = weekStart(now);
  const tagged = attempts.filter((a) => a.daily).sort((a, b) => a.at - b.at);
  const settled = tagged.find((a) => a.at >= start);
  if (settled) return settled.daily!.focus;
  const last = tagged.filter((a) => a.at >= start - 7 * DAY).pop()?.daily?.focus;

  const games = [...summaries].filter((s) => s.myColor).sort((a, b) => b.playedAt - a.playedAt).slice(0, RECENT_GAMES);
  const weights = games.map((g) => 0.5 ** (Math.max(0, now - g.playedAt) / DAY / HALF_LIFE_DAYS));
  const total = weights.reduce((a, b) => a + b, 0);
  const stats = computeStats(measured(attempts));

  let best = { theme: '', score: 0 };
  for (const theme of THEMES) {
    let inGames = 0;
    games.forEach((g, i) => {
      for (const m of FOCUS[theme]!.motifs) inGames += weights[i]! * ((g.missedMotifs[g.myColor!][m] ?? 0) + 0.5 * (g.allowedMotifs[g.myColor!][m] ?? 0));
    });
    const t = stats.themes.find((x) => x.theme === theme);
    // Few attempts say little, so the gap is pulled towards none.
    const inPuzzles = t && stats.performance !== undefined ? (Math.max(0, stats.performance - t.performance) / 400) * (t.attempts / (t.attempts + 10)) : 0;
    const score = ((total ? Math.min(1, inGames / total) : 0) + Math.min(1, inPuzzles)) * (theme === last ? 0.4 : 1);
    if (score > best.score) best = { theme, score };
  }
  // Nothing to go on yet: take the common tactics in turn.
  if (best.score < 0.05) return THEMES[Math.round(start / (7 * DAY)) % 7]!;
  return best.theme;
}

const TREND_GAMES = 20;
const TREND_MIN = 10;

/** How often you missed the focus in your latest games against the ones before; undefined until both sides have enough games. */
export function focusTrend(summaries: readonly GameSummary[], theme: string): { recent: number; before: number; games: number } | undefined {
  const motifs = FOCUS[theme]?.motifs ?? [];
  const games = [...summaries].filter((s) => s.myColor).sort((a, b) => b.playedAt - a.playedAt);
  // Equal windows, so the two counts compare directly.
  const n = Math.min(TREND_GAMES, games.length >> 1);
  if (!motifs.length || n < TREND_MIN) return undefined;
  const missed = (gs: readonly GameSummary[]) => gs.reduce((a, g) => a + motifs.reduce((b, m) => b + (g.missedMotifs[g.myColor!][m] ?? 0), 0), 0);
  return { recent: missed(games.slice(0, n)), before: missed(games.slice(n, 2 * n)), games: n };
}
