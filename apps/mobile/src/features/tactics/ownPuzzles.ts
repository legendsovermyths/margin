import type { ClassifyOutput, EngineOutput, PhaseOutput, TacticsOutput } from '@margin/core/pipeline/passes';
import type { Game, Ply } from '@margin/core/types';
import type { Puzzle } from '@margin/core/trainer/puzzles';
import type { MotifKind } from '@margin/core/tactics/motifs';
import { forSide, lineWinWhite } from '@margin/core/maths/winprob';
import { phaseOf } from '@margin/core/phase/divider';
import { extendPuzzleLine } from '@margin/core/trainer/extend';
import type { AnnotationRow } from '@margin/app/db/rows';
import { getStore } from '../../data/store';
import { TACTICS_NODES, evaluate, tacticsEngineVersion } from './engine';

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
 * Puzzles from one reviewed game (as on the desktop): positions where you made
 * a Mistake, Blunder or Miss and one move was clearly best (the next best line
 * is at least 10 win% worse). The opponent's previous move is replayed first,
 * as in Lichess puzzles. Moves within 2 win% of the best are also accepted.
 */
export function ownPuzzlesFromGame(g: Game, plies: readonly Ply[], rows: readonly Pick<AnnotationRow, 'passId' | 'data'>[]): Puzzle[] {
  if (!g.analysedAt || !g.myColor) return [];
  const a = Object.fromEntries(rows.map((r) => [r.passId, r.data]));
  const engine = a.engine as EngineOutput | undefined;
  const classify = a.classify as ClassifyOutput | undefined;
  const tactics = a.tactics as TacticsOutput | undefined;
  const phase = a.phase as PhaseOutput | undefined;
  if (!engine || !classify) return [];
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
  return out;
}

export async function buildOwnPuzzles(): Promise<Puzzle[]> {
  const store = await getStore();
  const games = (await store.allGames()).filter((g) => !!g.analysedAt && !!g.myColor);
  const out: Puzzle[] = [];
  for (const g of games) {
    const [plies, rows] = await Promise.all([store.plies(g.id), store.annotations(g.id)]);
    out.push(...ownPuzzlesFromGame(g, plies, rows));
  }
  return out;
}

/**
 * Lengthen a puzzle from your games while each next solver move stays the one
 * clear answer (see extendPuzzleLine). Cached per puzzle and engine, in the
 * same synced table as the desktop's.
 */
export async function withExtendedLine(p: Puzzle, signal?: AbortSignal): Promise<Puzzle> {
  if (!p.source) return p;
  try {
    const store = await getStore();
    const engine = `${await tacticsEngineVersion()}@${TACTICS_NODES}`;
    const cached = await store.getOwnLine(p.id);
    if (cached && cached.engine === engine) return { ...p, moves: cached.moves };
    const moves = await extendPuzzleLine(p.fen, p.moves, (fens, multipv) => evaluate(fens, multipv, signal));
    await store.putOwnLine({ id: p.id, moves, engine });
    return { ...p, moves };
  } catch {
    return p;
  }
}
