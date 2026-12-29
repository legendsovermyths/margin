import type { ClassifyOutput, EngineOutput, OpeningOutput, PhaseOutput, TacticsOutput } from '../pipeline/passes';
import type { EngineEval, Game, Ply } from '../types';
import type { Motif, MotifKind } from '../tactics/motifs';
import { classifyMove, isError } from '../classify/classify';
import { lineMaterial } from '../chess/line';
import { fenOf, legalMoveCount, pvPositions, sanOfUci, tryPositionFromFen } from '../chess/position';
import { forSide, lineWinWhite } from '../maths/winprob';
import { phaseOf } from '../phase/divider';
import { uniqueBest } from './extend';
import type { Attempt, OwnSource, Puzzle } from './puzzles';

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
  'removes-defender': 'capturingDefender',
  deflection: 'deflection',
  attraction: 'attraction',
  interference: 'interference',
  clearance: 'clearance',
  'in-between': 'intermezzo',
  'x-ray': 'xRayAttack',
  trapped: 'trappedPiece',
  'en-passant': 'enPassant',
  sacrifice: 'sacrifice',
};

type Rows = readonly { passId: string; data: unknown }[];

function passes(rows: Rows) {
  const a = Object.fromEntries(rows.map((r) => [r.passId, r.data]));
  return {
    engine: a.engine as EngineOutput | undefined,
    classify: a.classify as ClassifyOutput | undefined,
    tactics: a.tactics as TacticsOutput | undefined,
    phase: a.phase as PhaseOutput | undefined,
    opening: a.opening as OpeningOutput | undefined,
  };
}

const themesOf = (motifs: readonly Motif[] | undefined, phase: PhaseOutput | undefined, i: number): string[] => [
  ...new Set([...(motifs ?? []).flatMap((m) => MOTIF_THEME[m.kind] ?? []), ...(phase ? [phaseOf(i, phase)] : [])]),
];

/** Puzzles from your games are always unrated. */
const UNRATED = { rating: 1500, rd: 350, popularity: 0, plays: 0 };

/** Every position in a game where you could have played better, as a puzzle, and whether one move was clearly best there. */
function positions(g: Game, plies: readonly Ply[], rows: Rows): { puzzle: Puzzle; clear: boolean }[] {
  if (!g.analysedAt || !g.myColor) return [];
  const { engine, classify, tactics, phase } = passes(rows);
  if (!engine || !classify) return [];
  const out: { puzzle: Puzzle; clear: boolean }[] = [];
  plies.forEach((p, i) => {
    if (p.color !== g.myColor || i === 0) return;
    const c = classify.moves[i];
    const before = engine.evals[i];
    const best = before?.lines[0]?.pvUci[0];
    if (!c || !before || !best || best === p.uci) return;
    const clear = ['mistake', 'blunder', 'miss'].includes(c.cls) && c.secondWin !== undefined && c.bestWin - c.secondWin >= 10;
    const prev = plies[i - 1]!;
    const puzzle: Puzzle = {
      id: `g:${g.id}:${i}`,
      fen: prev.fenBefore,
      moves: [prev.uci, best],
      ...UNRATED,
      themes: themesOf(tactics?.missed[i], phase, i),
      accept: asGood(before, p.color),
      source: { ...sourceOf(g, p, i), loss: lossOf(c.bestWin, engine, i, p.color) },
    };
    out.push({ puzzle, clear });
  });
  return out;
}

/**
 * Puzzles from one reviewed game: positions where you made a Mistake, Blunder
 * or Miss and one move was clearly best (the next best line is at least 10
 * win% worse). The opponent's previous move is replayed first, as in Lichess
 * puzzles. Moves within 2 win% of the best are also accepted (and end the
 * puzzle). When a puzzle is picked, extendPuzzleLine lengthens it.
 */
export function ownPuzzlesFromGame(g: Game, plies: readonly Ply[], rows: Rows): Puzzle[] {
  return positions(g, plies, rows).flatMap((x) => (x.clear ? [x.puzzle] : []));
}

/** One position of a game as a puzzle. `clear`: it has one clear answer, so it can come back as one. */
export function ownPuzzleAt(ply: number, ...game: Parameters<typeof positions>): { puzzle: Puzzle; clear: boolean } | undefined {
  return positions(...game).find((x) => x.puzzle.source?.ply === ply);
}

/**
 * What your mistakes let your opponent do, from one reviewed game: your move
 * is played, then you find the answer to it from the other side, when there
 * was one clear best. Learning to see it is learning not to allow it.
 */
export function allowedFromGame(g: Game, plies: readonly Ply[], rows: Rows): Puzzle[] {
  if (!g.analysedAt || !g.myColor) return [];
  const { engine, classify, tactics, phase } = passes(rows);
  if (!engine || !classify) return [];
  const out: Puzzle[] = [];
  plies.forEach((p, i) => {
    const c = classify.moves[i];
    const after = engine.evals[i + 1];
    if (p.color !== g.myColor || !c || !after || !['mistake', 'blunder'].includes(c.cls)) return;
    const answer = uniqueBest(after, p.color === 'w' ? 'b' : 'w');
    if (!answer || !tactics?.threats[i]?.length) return;
    out.push({
      id: `a:${g.id}:${i}`,
      fen: p.fenBefore,
      moves: [p.uci, answer],
      ...UNRATED,
      themes: themesOf(tactics.threats[i], phase, i),
      source: { ...sourceOf(g, p, i), loss: lossOf(c.bestWin, engine, i, p.color), allowed: true },
    });
  });
  return out;
}

/** The most quiet positions one game gives, so a long manoeuvring game doesn't fill the pool. */
const QUIET_PER_GAME = 4;

/**
 * Positions from one reviewed game with nothing to win: the game is open, the
 * best line wins no material, the best move is not a capture or a check, and
 * at least three moves are about as good. For "Your move", where part of the
 * skill is knowing there is no tactic.
 */
export function quietFromGame(g: Game, plies: readonly Ply[], rows: Rows): Puzzle[] {
  if (!g.analysedAt || !g.myColor) return [];
  const { engine, phase, opening } = passes(rows);
  if (!engine) return [];
  const out: Puzzle[] = [];
  plies.forEach((p, i) => {
    const prev = plies[i - 1];
    const before = engine.evals[i];
    if (p.color !== g.myColor || !prev || !before || prev.isCheck || opening?.inBook[i] || p.legalMoveCount < 12) return;
    const [best, , third] = before.lines;
    if (!best?.pvUci[0] || !third || before.lines.some((l) => l.mateWhite !== undefined)) return;
    const win = forSide(lineWinWhite(best), p.color);
    if (win < 30 || win > 70 || win - forSide(lineWinWhite(third), p.color) > 3) return;
    if (/[x+]/.test(sanOfUci(p.fenBefore, best.pvUci[0]) ?? 'x') || lineMaterial(p.fenBefore, best.pvUci).net !== 0) return;
    out.push({
      id: `q:${g.id}:${i}`,
      fen: prev.fenBefore,
      moves: [prev.uci, best.pvUci[0]],
      ...UNRATED,
      themes: themesOf(undefined, phase, i),
      accept: asGood(before, p.color),
      quiet: true,
      source: sourceOf(g, p, i),
    });
  });
  const every = Math.max(1, Math.ceil(out.length / QUIET_PER_GAME));
  return out.filter((_, k) => k % every === 0);
}

/** Other first moves within 2 win% of the best. */
function asGood(before: EngineEval, color: Ply['color']): string[] {
  const win = (l: EngineEval['lines'][number]) => forSide(lineWinWhite(l), color);
  return before.lines.slice(1).flatMap((l) => (l.pvUci[0] && win(before.lines[0]!) - win(l) <= 2 ? [l.pvUci[0]] : []));
}

function lossOf(bestWin: number, engine: EngineOutput, i: number, color: Ply['color']): number | undefined {
  const after = engine.evals[i + 1]?.lines[0];
  return after ? Math.max(0, Math.round(bestWin - forSide(lineWinWhite(after), color))) : undefined;
}

const sourceOf = (g: Game, p: Ply, i: number): OwnSource => ({ gameId: g.id, ply: i, played: p.san, playedAt: g.playedAt, opponent: (g.myColor === 'w' ? g.black : g.white).name });

/** Is a move in a quiet position sound? Anything up to a Good counts: the point is to give nothing away. */
export function isSound(fen: string, uci: string, before: EngineEval, after: EngineEval): boolean {
  const pos = tryPositionFromFen(fen);
  if (!pos) return false;
  const c = classifyMove({ color: pos.turn === 'white' ? 'w' : 'b', uci, fenBefore: fen, legalMoveCount: legalMoveCount(pos), inBook: false, isPromotion: uci.length === 5, before, after });
  return !isError(c.cls);
}

/** What to say once a quiet position is over. */
export function quietNote(p: Puzzle): string[] {
  const fen = pvPositions(p.fen, p.moves, 1)[1];
  if (!fen) return [];
  const san = (u: string) => sanOfUci(fenOf(fen), u);
  const others = (p.accept ?? []).flatMap((u) => san(u) ?? []);
  const rest = others.length ? ` ${others.join(' and ')} ${others.length === 1 ? 'is' : 'are'} about as good.` : '';
  return ['Nothing to win here, so a sound move is the answer.', `The engine’s first choice was ${san(p.moves[1]!)}.${rest}`];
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
