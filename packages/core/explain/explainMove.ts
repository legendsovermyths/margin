import { THRESHOLDS, classifyMove, type Classification } from '../classify/classify';
import { capturedRole, isCaptureMove, lineMaterial } from '../chess/line';
import { fenOf, legalMoveCount, legalMoveFromUci, sanOfUci, standardUci, tryPositionFromFen } from '../chess/position';
import { detectIdeas } from '../ideas/ideas';
import { dividePhases, phaseOf } from '../phase/divider';
import { bestMoveIdeas } from '../pipeline/passes/explain';
import { flipCategory } from '../chess/outcome';
import { pieceCount } from '../pipeline/passes/tablebase';
import { moveMotifs } from '../pipeline/passes/tactics';
import { passTurn, threatProbePositions } from '../pipeline/passes/threatcheck';
import type { Color, EngineEval, TablebaseResult } from '../types';
import { composeFreeMove } from './bubble';
import { buildFacts, type ExplainFacts } from './facts';
import { LINE_PLIES, describeThreat, directThreat, type ThreatFact } from './reasons';

export interface EarlierMove {
  fenBefore: string;
  uci: string;
  san: string;
}

export interface ExplainMoveInput {
  fen: string;
  uci: string;
  /** Moves that led to `fen`, oldest first; empty for a position set up on the board. */
  earlier: readonly EarlierMove[];
}

export interface ExplainServices {
  /** Evaluations of the positions, in order, all with the same search budget. */
  evaluate(fens: string[]): Promise<EngineEval[]>;
  probeTablebase?(fen: string): Promise<TablebaseResult | null>;
}

export interface MoveExplanation {
  fen: string;
  fenAfter: string;
  uci: string;
  text: string;
  /** The same without pointing to the better move, for when the two are side by side. */
  brief: string;
  facts: ExplainFacts;
  classification: Classification;
  before: EngineEval;
  after: EngineEval;
  /** The threat in the position that the move deals with. */
  answers?: Omit<ThreatFact, 'replySan'>;
}

const colorOf = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'b' : 'w');

/**
 * Explain any legal move in any position, with the rules a game review uses
 * but without a game: no players, no ratings, and earlier moves only if there
 * are some. Undefined when the move isn't legal.
 */
export async function explainMove(i: ExplainMoveInput, services: ExplainServices): Promise<MoveExplanation | undefined> {
  const pos = tryPositionFromFen(i.fen);
  const move = pos && legalMoveFromUci(pos, i.uci);
  const san = move && sanOfUci(i.fen, i.uci);
  if (!pos || !move || !san) return undefined;
  const uci = standardUci(pos, move);
  const next = pos.clone();
  next.play(move);
  const fenAfter = fenOf(next);
  const color = colorOf(i.fen);
  const prev = i.earlier.at(-1);

  const passed = !isCaptureMove(pos, uci) ? passTurn(i.fen) : undefined;
  const wanted = [i.fen, fenAfter, ...(prev ? [prev.fenBefore] : []), ...(passed ? [passed] : [])];
  const evals = await services.evaluate(wanted);
  const before = evals[0]!;
  const after = evals[1]!;
  const beforePrev = prev ? evals[2] : undefined;
  const free = passed ? evals.at(-1) : undefined;

  const grade = (m: { fen: string; uci: string; before: EngineEval; after: EngineEval }, p?: Parameters<typeof classifyMove>[0]['prev']) => {
    const at = tryPositionFromFen(m.fen)!;
    return classifyMove({
      color: colorOf(m.fen),
      uci: m.uci,
      fenBefore: m.fen,
      legalMoveCount: legalMoveCount(at),
      // Theory explains nothing by itself, and a dubious gambit should say why it is dubious.
      inBook: false,
      isPromotion: m.uci.length > 4,
      before: m.before,
      after: m.after,
      prev: p,
    });
  };
  const classification = grade(
    { fen: i.fen, uci, before, after },
    prev && beforePrev
      ? {
          uci: prev.uci,
          isCapture: capturedRole(prev.fenBefore, prev.uci) !== null,
          loss: grade({ fen: prev.fenBefore, uci: prev.uci, before: beforePrev, after: before }).loss,
          before: beforePrev,
        }
      : undefined,
  );

  const ply = { fenBefore: i.fen, fenAfter, uci };
  const probeFen = threatProbePositions([ply], [before, after], [classification]).get(0);
  const canProbe = services.probeTablebase && pieceCount(i.fen) <= 7 && i.fen.split(' ')[2] === '-';
  const [probeEval, tbBefore, tbAfter] = await Promise.all([
    probeFen ? services.evaluate([probeFen]).then((r) => r[0]) : undefined,
    canProbe ? services.probeTablebase!(i.fen) : undefined,
    canProbe ? services.probeTablebase!(fenAfter) : undefined,
  ]);

  const fens = [...i.earlier.map((m) => m.fenBefore), i.fen];
  const phase = phaseOf(fens.length - 1, dividePhases(fens));
  const moveNumber = Number(i.fen.split(' ')[5]) || 1;
  const ideaInput = {
    fenBefore: i.fen,
    uci,
    color,
    moveNumber,
    phase,
    ownEarlierUci: i.earlier.filter((m) => colorOf(m.fenBefore) === color).map((m) => m.uci),
    prev: prev ? { uci: prev.uci, isCapture: capturedRole(prev.fenBefore, prev.uci) !== null } : undefined,
  };
  const motifs = moveMotifs({ ...ply, color, cls: classification.cls, before, after, prev });
  const facts = buildFacts({
    ...ply,
    ply: i.earlier.length,
    moveNumber,
    color,
    san,
    before,
    after,
    classification,
    motifsPlayed: motifs.played,
    motifsMissed: motifs.missed,
    threats: motifs.threats,
    phase,
    prevSan: prev?.san,
    prev,
    tablebase: tbBefore && tbAfter ? { before: tbBefore.category, after: flipCategory(tbAfter.category) } : undefined,
    // "Every piece is safe" is said of a whole game's quiet moves; here the text has its own words for that.
    ideas: detectIdeas({ ...ideaInput, san, replyUci: after.lines[0]?.pvUci[0] }).filter((x) => x.kind !== 'all-protected'),
    bestIdeas: bestMoveIdeas({ ...ideaInput, bestPv: before.lines[0]?.pvUci }),
    probe: probeFen && probeEval ? { fen: probeFen, eval: probeEval } : undefined,
  });

  const answers = passed && free && classification.loss <= THRESHOLDS.good ? answeredThreat(passed, free, fenAfter, after) : undefined;
  const drawn = after.terminal === 'stalemate' || after.terminal === 'insufficient' ? after.terminal : undefined;
  const to = uci.slice(2, 4);
  const takesBack = facts.took && prev?.uci.slice(2, 4) === to && capturedRole(prev.fenBefore, prev.uci) ? to : undefined;
  const about = { answers, drawn, takesBack };
  return { fen: i.fen, fenAfter, uci, text: composeFreeMove(facts, about), brief: composeFreeMove({ ...facts, bestShown: true }, about), facts, classification, before, after, answers };
}

/**
 * The opponent's threat before the move, if none of their best replies still
 * carries out anything like it.
 */
function answeredThreat(passed: string, free: EngineEval, fenAfter: string, after: EngineEval): MoveExplanation['answers'] {
  const line = directThreat(passed, free);
  if (!line?.pvUci[0]) return undefined;
  const opp = colorOf(passed);
  if (after.lines.some((l) => l.mateWhite !== undefined && (opp === 'w' ? l.mateWhite > 0 : l.mateWhite < 0))) return undefined;
  const already = Math.max(0, ...after.lines.map((l) => lineMaterial(fenAfter, l.pvUci, LINE_PLIES + 1).net));
  if (already >= 2) return undefined;
  return describeThreat(passed, line, opp === 'w' ? 'white' : 'black', already);
}
