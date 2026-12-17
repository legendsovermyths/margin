import type { ClassifyOutput, EngineOutput, TacticsOutput } from '@core/pipeline/passes';
import type { Puzzle } from '@core/trainer/puzzles';
import type { MotifKind } from '@core/tactics/motifs';
import { forSide, lineWinWhite } from '@core/maths/winprob';
import { phaseOf } from '@core/phase/divider';
import type { PhaseOutput } from '@core/pipeline/passes';
import { db } from '../../db/schema';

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

/**
 * Puzzles from your own reviewed games: positions where you made a Mistake,
 * Blunder or Miss and one move was clearly best (the next best line is at
 * least 10 win% worse). The opponent's previous move is replayed first, as
 * in Lichess puzzles. Moves within 2 win% of the best are also accepted.
 */
export async function buildOwnPuzzles(): Promise<Puzzle[]> {
  const games = await db.games.filter((g) => !!g.analysedAt && !!g.myColor).toArray();
  const out: Puzzle[] = [];
  for (const g of games) {
    const [plies, rows] = await Promise.all([db.plies.where('gameId').equals(g.id).sortBy('index'), db.annotations.where('gameId').equals(g.id).toArray()]);
    const a = Object.fromEntries(rows.map((r) => [r.passId, r.data]));
    const engine = a.engine as EngineOutput | undefined;
    const classify = a.classify as ClassifyOutput | undefined;
    const tactics = a.tactics as TacticsOutput | undefined;
    const phase = a.phase as PhaseOutput | undefined;
    if (!engine || !classify) continue;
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
        source: { gameId: g.id, ply: i, played: p.san },
      });
    });
  }
  return out;
}
