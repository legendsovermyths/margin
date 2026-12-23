import type { ClassifyOutput, EngineOutput, PhaseOutput, TacticsOutput } from '@margin/core/pipeline/passes';
import type { Game, Ply } from '@margin/core/types';
import type { Puzzle } from '@margin/core/trainer/puzzles';
import type { MotifKind } from '@margin/core/tactics/motifs';
import { forSide, lineWinWhite } from '@margin/core/maths/winprob';
import { phaseOf } from '@margin/core/phase/divider';
import type { AnnotationRow } from '../db/rows';

const MOTIF_THEME: Partial<Record<MotifKind, string>> = {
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

/** Every position in a game where you could have played better, as a puzzle, and whether one move was clearly best there. */
function positions(g: Game, plies: readonly Ply[], rows: readonly Pick<AnnotationRow, 'passId' | 'data'>[]): { puzzle: Puzzle; clear: boolean }[] {
  if (!g.analysedAt || !g.myColor) return [];
  const a = Object.fromEntries(rows.map((r) => [r.passId, r.data]));
  const engine = a.engine as EngineOutput | undefined;
  const classify = a.classify as ClassifyOutput | undefined;
  const tactics = a.tactics as TacticsOutput | undefined;
  const phase = a.phase as PhaseOutput | undefined;
  if (!engine || !classify) return [];
  const out: { puzzle: Puzzle; clear: boolean }[] = [];
  plies.forEach((p, i) => {
    if (p.color !== g.myColor || i === 0) return;
    const c = classify.moves[i];
    const before = engine.evals[i];
    const best = before?.lines[0];
    if (!c || !before || !best?.pvUci[0] || best.pvUci[0] === p.uci) return;
    const clear = ['mistake', 'blunder', 'miss'].includes(c.cls) && c.secondWin !== undefined && c.bestWin - c.secondWin >= 10;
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
    const puzzle: Puzzle = {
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
      source: { gameId: g.id, ply: i, played: p.san },
    };
    out.push({ puzzle, clear });
  });
  return out;
}

/**
 * Puzzles from one reviewed game: positions where you made
 * a Mistake, Blunder or Miss and one move was clearly best (the next best line
 * is at least 10 win% worse). The opponent's previous move is replayed first,
 * as in Lichess puzzles. Moves within 2 win% of the best are also accepted.
 */
export function ownPuzzlesFromGame(g: Game, plies: readonly Ply[], rows: readonly Pick<AnnotationRow, 'passId' | 'data'>[]): Puzzle[] {
  return positions(g, plies, rows).flatMap((x) => (x.clear ? [x.puzzle] : []));
}

/** One position of a game as a puzzle. `clear`: it has one clear answer, so it can come back as one. */
export function ownPuzzleAt(ply: number, ...[g, plies, rows]: Parameters<typeof positions>): { puzzle: Puzzle; clear: boolean } | undefined {
  return positions(g, plies, rows).find((x) => x.puzzle.source?.ply === ply);
}
