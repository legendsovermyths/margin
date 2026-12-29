import { gradedAlike, type GameSummary } from '../pipeline/passes/summary';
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
  deflection: { name: 'deflections', motifs: ['deflection'] },
  trappedPiece: { name: 'trapped pieces', motifs: ['trapped'] },
  capturingDefender: { name: 'taking the defender', motifs: ['removes-defender'] },
  intermezzo: { name: 'in-between moves', motifs: ['in-between'] },
  attraction: { name: 'luring a piece', motifs: ['attraction'] },
};
export const FOCUS_THEMES = Object.keys(FOCUS);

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

  let best = { theme: '', score: 0 };
  for (const spot of blindSpots(summaries, attempts, now)) {
    const score = spot.cost * (spot.theme === last ? 0.4 : 1);
    if (score > best.score) best = { theme: spot.theme, score };
  }
  // Nothing to go on yet: take the common tactics in turn.
  if (best.score < 0.05) return FOCUS_THEMES[Math.round(start / (7 * DAY)) % 7]!;
  return best.theme;
}

export interface BlindSpot {
  theme: string;
  name: string;
  /** First tries at puzzles with this theme. */
  puzzles?: { solved: number; attempts: number };
  /** In your recent games: missed by you, and allowed to your opponent. Undefined for tactics games aren't checked for. */
  inGames?: { missed: number; allowed: number };
  /** Your latest games against the ones before, when there are enough. */
  trend?: { recent: number; before: number; games: number };
  /** How much it costs you, 0–2: recent games weigh most, puzzles count where you do worse than usual. */
  cost: number;
}

/** Each tactic in your puzzles and in your games side by side, costliest first; ones with nothing to show are left out. */
export function blindSpots(summaries: readonly GameSummary[], attempts: readonly FocusAttempt[], now: number): BlindSpot[] {
  const games = recentGames(summaries);
  const weights = games.map((g) => 0.5 ** (Math.max(0, now - g.playedAt) / DAY / HALF_LIFE_DAYS));
  const total = weights.reduce((a, b) => a + b, 0);
  const stats = computeStats(measured(attempts));
  return FOCUS_THEMES.map((theme): BlindSpot => {
    const { name, motifs } = FOCUS[theme]!;
    let missed = 0;
    let allowed = 0;
    let weighted = 0;
    games.forEach((g, i) => {
      for (const m of motifs) {
        const [a, b] = [g.missedMotifs[g.myColor!][m] ?? 0, g.allowedMotifs[g.myColor!][m] ?? 0];
        missed += a;
        allowed += b;
        weighted += weights[i]! * (a + 0.5 * b);
      }
    });
    const t = stats.themes.find((x) => x.theme === theme);
    // Few attempts say little, so the gap is pulled towards none.
    const inPuzzles = t && stats.performance !== undefined ? (Math.max(0, stats.performance - t.performance) / 400) * (t.attempts / (t.attempts + 10)) : 0;
    return {
      theme,
      name,
      puzzles: t && { solved: t.solved, attempts: t.attempts },
      inGames: motifs.length && games.length ? { missed, allowed } : undefined,
      trend: focusTrend(summaries, theme),
      // Levels off towards 1 but never ties, so of two tactics missed in every game the worse one leads.
      cost: (total ? 1 - Math.exp(-weighted / total) : 0) + Math.min(1, inPuzzles),
    };
  })
    .filter((s) => s.puzzles || (s.inGames && s.inGames.missed + s.inGames.allowed > 0))
    .sort((a, b) => b.cost - a.cost);
}

/** Your latest reviewed games, newest first: what the blind spots are drawn from. */
export const recentGames = (summaries: readonly GameSummary[]): GameSummary[] =>
  [...summaries]
    .filter((s) => s.myColor)
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, RECENT_GAMES);

/** Attempts before a share of puzzles solved is worth quoting. */
const ENOUGH = 6;

/** The one thing to take from the map: a tactic you can see in puzzles but miss in games, or simply the costliest. */
export function blindSpotLine(spots: readonly BlindSpot[], games: number): string | undefined {
  const last = `your last ${games === 1 ? 'game' : `${games} games`}`;
  const inGames = spots.filter((s) => (s.inGames?.missed ?? 0) >= 2);
  const known = inGames.find((s) => s.puzzles && s.puzzles.attempts >= ENOUGH && s.puzzles.solved / s.puzzles.attempts >= 0.65);
  if (known) return `You solve ${Math.round((100 * known.puzzles!.solved) / known.puzzles!.attempts)}% of ${known.name} in puzzles, but missed ${known.inGames!.missed} in ${last}.`;
  const top = inGames[0];
  return top && `You missed ${top.inGames!.missed} ${top.name} in ${last}.`;
}

const TREND_GAMES = 20;
const TREND_MIN = 10;

/** How often you missed the focus in your latest games against the ones before; undefined until both sides have enough games, graded by the same rules. */
export function focusTrend(summaries: readonly GameSummary[], theme: string): { recent: number; before: number; games: number } | undefined {
  const motifs = FOCUS[theme]?.motifs ?? [];
  const games = [...summaries].filter((s) => s.myColor).sort((a, b) => b.playedAt - a.playedAt);
  // Equal windows, so the two counts compare directly.
  const n = Math.min(TREND_GAMES, games.length >> 1);
  if (!motifs.length || n < TREND_MIN || !gradedAlike(games.slice(0, 2 * n))) return undefined;
  const missed = (gs: readonly GameSummary[]) => gs.reduce((a, g) => a + motifs.reduce((b, m) => b + (g.missedMotifs[g.myColor!][m] ?? 0), 0), 0);
  return { recent: missed(games.slice(0, n)), before: missed(games.slice(n, 2 * n)), games: n };
}
