import type { ClassifyOutput, EngineOutput, PhaseOutput, TacticsOutput } from '../pipeline/passes';
import type { Game, Ply } from '../types';
import type { MotifKind } from '../tactics/motifs';
import { forSide, lineWinWhite } from '../maths/winprob';
import { phaseOf } from '../phase/divider';
import type { Attempt, Puzzle } from './puzzles';

/** The puzzle theme each motif found in games corresponds to. */
export const MOTIF_THEME: Partial<Record<MotifKind, string>> = {
  fork: 'fork',
  pin: 'pin',
  skewer: 'skewer',
  'discovered-attack': 'discoveredAttack',
  'discovered-check': 'discoveredCheck',
  'double-check': 'doubleCheck',
  hanging: 'hangingPiece',
  mate: 'mate',
  'back-rank-mate': 'backRankMate',
  'mate-threat': 'mate',
  promotion: 'promotion',
  underpromotion: 'underPromotion',
};

/**
 * Puzzles from one reviewed game: positions where you made a Mistake, Blunder
 * or Miss and one move was clearly best (the next best line is at least 10
 * win% worse). The opponent's previous move is replayed first, as in Lichess
 * puzzles. Moves within 2 win% of the best are also accepted (and end the
 * puzzle). When a puzzle is picked, extendPuzzleLine lengthens it.
 */
export function ownPuzzlesFromGame(g: Game, plies: readonly Ply[], rows: readonly { passId: string; data: unknown }[]): Puzzle[] {
  if (!g.analysedAt || !g.myColor) return [];
  const a = Object.fromEntries(rows.map((r) => [r.passId, r.data]));
  const engine = a.engine as EngineOutput | undefined;
  const classify = a.classify as ClassifyOutput | undefined;
  const tactics = a.tactics as TacticsOutput | undefined;
  const phase = a.phase as PhaseOutput | undefined;
  if (!engine || !classify) return [];
  const opponent = (g.myColor === 'w' ? g.black : g.white).name;
  const out: Puzzle[] = [];
  plies.forEach((p, i) => {
    if (p.color !== g.myColor || i === 0) return;
    const c = classify.moves[i];
    if (!c || !['mistake', 'blunder', 'miss'].includes(c.cls)) return;
    const before = engine.evals[i];
    const best = before?.lines[0];
    if (!before || !best?.pvUci[0] || c.secondWin === undefined || c.bestWin - c.secondWin < 10) return;
    const accept = before.lines
      .slice(1)
      .filter((l) => l.pvUci[0] && c.bestWin - forSide(lineWinWhite(l), p.color) <= 2)
      .map((l) => l.pvUci[0]!);
    const prev = plies[i - 1]!;
    const themes = new Set<string>();
    for (const m of tactics?.missed[i] ?? []) {
      const t = MOTIF_THEME[m.kind];
      if (t) themes.add(t);
    }
    if (phase) themes.add(phaseOf(i, phase));
    const after = engine.evals[i + 1]?.lines[0];
    out.push({
      id: `g:${g.id}:${i}`,
      fen: prev.fenBefore,
      moves: [prev.uci, best.pvUci[0]],
      // Puzzles from your games are always unrated.
      rating: 1500,
      rd: 350,
      popularity: 0,
      plays: 0,
      themes: [...themes],
      accept,
      source: {
        gameId: g.id,
        ply: i,
        played: p.san,
        playedAt: g.playedAt,
        opponent,
        loss: after ? Math.max(0, Math.round(c.bestWin - forSide(lineWinWhite(after), p.color))) : undefined,
      },
    });
  });
  return out;
}

const DAY = 86_400_000;
/** A position you solved can come round again after this long. */
const REST_DAYS = 60;

/**
 * Your own positions worth training now, best first: recent games lead, then
 * costly mistakes and the week's focus. Ones you tried lately are left out
 * (a miss returns through its review), and a game used today steps back so a
 * session draws on several.
 */
export function rankOwnPuzzles(pool: readonly Puzzle[], attempts: readonly (Attempt & { puzzle?: Puzzle })[], opts: { now: number; focus?: string; today: string }): Puzzle[] {
  const rested = new Set<string>();
  const usedToday = new Map<string, number>();
  for (const a of attempts) {
    if (opts.now - a.at < REST_DAYS * DAY) rested.add(a.puzzleId);
    const game = a.puzzle?.source?.gameId;
    if (game && a.daily?.day === opts.today) usedToday.set(game, (usedToday.get(game) ?? 0) + 1);
  }
  const score = (p: Puzzle) => {
    const s = p.source!;
    const age = Math.max(0, opts.now - (s.playedAt ?? 0)) / DAY;
    return 0.5 ** (age / 14) + Math.min(s.loss ?? 20, 40) / 80 + (opts.focus && p.themes.includes(opts.focus) ? 0.25 : 0) - 0.5 * (usedToday.get(s.gameId) ?? 0);
  };
  return pool
    .filter((p) => p.source && !rested.has(p.id))
    .map((p) => ({ p, s: score(p) }))
    .sort((a, b) => b.s - a.s || a.p.id.localeCompare(b.p.id))
    .map((x) => x.p);
}
