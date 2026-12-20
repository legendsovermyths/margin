import type { ClassifyOutput, EngineOutput, TacticsOutput } from '@margin/core/pipeline/passes';
import type { Puzzle } from '@margin/core/trainer/puzzles';
import type { MotifKind } from '@margin/core/tactics/motifs';
import { forSide, lineWinWhite } from '@margin/core/maths/winprob';
import { phaseOf } from '@margin/core/phase/divider';
import type { PhaseOutput } from '@margin/core/pipeline/passes';
import { extendPuzzleLine } from '@margin/core/trainer/extend';
import { fenKey } from '@margin/core/chess/position';
import { ENGINE_PRESETS } from '@margin/core/types';
import { db } from '../../db/schema';
import { evaluatePositions } from '../../engine/nativeProvider';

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
 * in Lichess puzzles. Moves within 2 win% of the best are also accepted (and
 * end the puzzle). When a puzzle is picked, withExtendedLine lengthens it.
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

/**
 * Lengthen a puzzle from your games while each next solver move stays the one
 * clear answer (see extendPuzzleLine). Cached per puzzle and engine.
 */
export async function withExtendedLine(p: Puzzle): Promise<Puzzle> {
  if (!p.source) return p;
  const status = await window.margin.engine.status();
  const nodes = ENGINE_PRESETS.fast.nodes;
  const engine = `${status.version ?? 'unknown'}@${nodes}`;
  const cached = await db.ownPuzzleLines.get(p.id);
  if (cached && cached.engine === engine) return { ...p, moves: cached.moves };
  try {
    const moves = await extendPuzzleLine(p.fen, p.moves, (fens, multipv) =>
      evaluatePositions(
        fens.map((fen) => ({ fen, fenKey: fenKey(fen) })),
        { limits: { nodes }, multipv, version: status.version ?? 'unknown' },
      ),
    );
    await db.ownPuzzleLines.put({ id: p.id, moves, engine });
    return { ...p, moves };
  } catch {
    return p;
  }
}
