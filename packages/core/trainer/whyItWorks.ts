import type { EngineEval, EngineLine } from '../types';
import { materialFor, PIECE_VALUE } from '../chess/material';
import { capturedRole, isCaptureMove } from '../chess/line';
import type { Position } from 'chessops/chess';
import type { Role } from 'chessops/types';
import { fenOf, pvPositions, pvToSan } from '../chess/position';
import { primaryMotif, motifPhrase } from '../explain/phrases';
import { formatEval } from '../maths/winprob';
import { tagMove, type Motif } from '../tactics/motifs';

export interface WhyInput {
  /** Puzzle position, before the opponent's first move. */
  fen: string;
  /** Opponent's move, then the solution (solver, opponent, solver, …), UCI. */
  moves: readonly string[];
  /** Engine evaluation of the first position the solver faces (MultiPV ≥ 2). */
  first?: EngineEval;
  /** Engine evaluation after the last solution move (the opponent's best defence). */
  final?: EngineEval;
}

export interface WhyFacts {
  /** Solver moves in SAN, in order. */
  solverSan: string[];
  /** The tactic behind each solver move, where one was detected. */
  motifs: { san: string; motif: Motif }[];
  /** The solution ends in checkmate on the board. */
  mates: boolean;
  /** Material the solver is up once captures stop, relative to the position shown (points). */
  materialGain?: number;
  /** Pieces each side lost over the same stretch. */
  trade?: { won: Role[]; lost: Role[] };
  /** Evaluation of the solution's first move and of the runner-up, from the solver's side. */
  solutionEval?: string;
  alternative?: { san: string; eval: string };
  onlyLegal?: boolean;
}

/**
 * Collect verifiable facts about why a puzzle's solution works. Motifs come
 * from board geometry checked along the line; material comes from playing
 * the line out (plus the engine's best defence) until captures stop; the
 * alternative comes from the engine's second line. Nothing is guessed.
 */
export function whyFacts(i: WhyInput): WhyFacts | undefined {
  const line = pvPositions(i.fen, i.moves);
  if (line.length !== i.moves.length + 1) return undefined;
  const startIdx = 1;
  const start = line[startIdx]!;
  const solver = start.turn;
  const san = pvToSan(i.fen, i.moves);
  const facts: WhyFacts = { solverSan: [], motifs: [], mates: false };

  const firstTop = i.first?.lines[0];
  const firstMate = firstTop?.mateWhite;
  const moverMate = firstMate === undefined ? undefined : solver === 'white' ? firstMate : -firstMate;
  for (let k = startIdx; k < i.moves.length; k += 2) {
    const s = san[k]!;
    facts.solverSan.push(s);
    const fenK = fenAt(i.fen, i.moves, k);
    if (!fenK) continue;
    const rest = i.moves.slice(k + 1);
    const tail = k + 1 >= i.moves.length && i.final?.lines[0] ? [...i.final.lines[0].pvUci] : [];
    const tags = tagMove(fenK, i.moves[k]!, [...rest, ...tail], {
      prevUci: i.moves[k - 1],
      prevCaptured: capturedRole(fenAt(i.fen, i.moves, k - 1) ?? i.fen, i.moves[k - 1]!),
      mateInAfter: k === startIdx && moverMate !== undefined && moverMate > 0 ? moverMate : undefined,
    });
    const m = primaryMotif(tags);
    if (m && motifPhrase(m)) facts.motifs.push({ san: s, motif: m });
  }

  const end = line[line.length - 1]!;
  facts.mates = end.isCheckmate();
  if (!facts.mates) {
    // Play on with the engine's defence until no capture follows. Material is
    // counted from the position shown, before the opponent's move.
    const defence = i.final?.lines[0]?.pvUci ?? [];
    const all = [...i.moves, ...defence];
    const full = pvPositions(i.fen, all, all.length);
    let idx = line.length - 1;
    while (idx < full.length - 1 && isCaptureMove(full[idx]!, all[idx]!)) idx++;
    const nextKnownQuiet = idx < full.length - 1;
    const arrivedByCapture = isCaptureMove(full[idx - 1]!, all[idx - 1]!);
    if (nextKnownQuiet || !arrivedByCapture) {
      facts.materialGain = materialFor(full[idx]!, solver) - materialFor(line[0]!, solver);
      facts.trade = trade(line[0]!, full[idx]!, solver);
    }
  }

  let legal = 0;
  for (const [, dests] of start.allDests()) legal += dests.size();
  if (legal === 1) facts.onlyLegal = true;
  else if (i.first && firstTop) {
    const second = i.first.lines[1];
    if (firstTop.pvUci[0] === i.moves[startIdx] && second?.pvUci[0]) {
      facts.solutionEval = formatFor(firstTop, solver);
      facts.alternative = { san: pvToSan(fenOf(start), [second.pvUci[0]])[0]!, eval: formatFor(second, solver) };
    }
  }
  return facts;
}

const ROLES: Role[] = ['queen', 'rook', 'bishop', 'knight', 'pawn'];
const NUMBER = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

/** Net pieces won and lost between two positions, and what they add up to for `side`. */
export function tradeBetween(from: Position, to: Position, side: 'white' | 'black'): { won: Role[]; lost: Role[]; points: number } {
  const value = (rs: readonly Role[]) => rs.reduce((a, r) => a + PIECE_VALUE[r], 0);
  const t = trade(from, to, side);
  return { ...t, points: value(t.won) - value(t.lost) };
}

/** Net pieces won and lost; like pieces traded off cancel out. Promotions count as gains. */
function trade(from: Position, to: Position, side: 'white' | 'black'): { won: Role[]; lost: Role[] } {
  const opp = side === 'white' ? 'black' : 'white';
  const won: Role[] = [];
  const lost: Role[] = [];
  for (const r of ROLES) {
    const count = (c: 'white' | 'black', p: Position) => p.board.pieces(c, r).size();
    const net = count(opp, from) - count(opp, to) - (count(side, from) - count(side, to));
    if (net > 0) won.push(...Array<Role>(net).fill(r));
    if (net < 0) lost.push(...Array<Role>(-net).fill(r));
  }
  return { won, lost };
}

/** "a rook and two pawns" */
export function describePieces(roles: readonly Role[]): string {
  const parts = ROLES.flatMap((r) => {
    const n = roles.filter((x) => x === r).length;
    if (!n) return [];
    return [n === 1 ? `a ${r}` : `${NUMBER[n] ?? n} ${r}s`];
  });
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Plain sentences built only from the facts. */
export function whyItWorks(f: WhyFacts): string[] {
  const out: string[] = [];
  for (const { san, motif } of f.motifs.slice(0, 2)) out.push(`${san} ${motifPhrase(motif)}.`);
  const saidMate = f.motifs.some((m) => m.motif.kind === 'mate' || m.motif.kind === 'back-rank-mate');
  if (f.mates && !saidMate) out.push(f.solverSan.length === 1 ? 'It is checkmate.' : `The line ends in checkmate after ${f.solverSan.length} moves.`);
  else if (f.materialGain !== undefined && f.materialGain > 0 && f.trade?.won.length) {
    const won = describePieces(f.trade.won);
    const lost = f.trade.lost.length ? ` for ${describePieces(f.trade.lost)}` : '';
    const pts = `${f.materialGain} ${f.materialGain === 1 ? 'point' : 'points'}`;
    out.push(`Once the captures are over you have won ${won}${lost}, ${pts} of material.`);
  }
  if (f.onlyLegal) out.push(`${f.solverSan[0]} is the only legal move.`);
  else if (f.alternative && f.solutionEval)
    out.push(`The next best move, ${f.alternative.san}, only keeps ${f.alternative.eval} for you, against ${f.solutionEval} after ${f.solverSan[0]}.`);
  return out;
}

function fenAt(fen: string, moves: readonly string[], k: number): string | undefined {
  const pos = pvPositions(fen, moves, k)[k];
  return pos ? fenOf(pos) : undefined;
}

/** Format an engine line from one side's point of view (+ is good for `side`). */
export function formatFor(line: EngineLine, side: 'white' | 'black'): string {
  if (side === 'white') return formatEval(line);
  return formatEval({ ...line, cpWhite: line.cpWhite === undefined ? undefined : -line.cpWhite, mateWhite: line.mateWhite === undefined ? undefined : -line.mateWhite });
}
