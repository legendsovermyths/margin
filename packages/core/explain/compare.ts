import { THRESHOLDS } from '../classify/classify';
import { capturedRole, lineMaterial } from '../chess/line';
import { pawnStructure } from '../chess/material';
import { fenKey, fenOf, pvPositions, sanOfUci } from '../chess/position';
import { evalWinWhite, forSide } from '../maths/winprob';
import { outcomeRank } from '../pipeline/passes/tablebase';
import { tagMove } from '../tactics/motifs';
import type { MoveExplanation } from './explainMove';
import { motifPhrase, primaryMotif } from './phrases';
import { LINE_PLIES } from './reasons';

export interface ComparedMove {
  /** What sets the end of this move's line apart from the others'. */
  notes: string[];
  /** Moves of the line, counting this one, until that point. 0 when there is nothing to look at. */
  endPly: number;
}

export interface Comparison {
  /** How the moves rank, in a sentence or two. */
  verdict: string;
  /** In the order the moves were given. */
  moves: ComparedMove[];
}

/** Evaluations this close (win-percentage points) are not told apart. */
const EQUAL = THRESHOLDS.excellent * 100;

const list = (xs: readonly string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const san = (m: MoveExplanation) => m.facts.moveSan;
const lineOf = (m: MoveExplanation) => [m.uci, ...(m.after.lines[0]?.pvUci ?? [])];

/** The mover's winning chances after a move; the tablebase's word is final where it has one. */
function winAfter(m: MoveExplanation): number {
  const known = m.facts.tablebase ? outcomeRank(m.facts.tablebase.after) : -1;
  return known >= 0 ? known * 50 : forSide(evalWinWhite(m.after), m.facts.side === 'White' ? 'w' : 'b');
}

/**
 * Compare moves from one position. They must have been searched with the same
 * budget. The order they are given in makes no difference to what is said.
 */
export function compareMoves(moves: readonly MoveExplanation[]): Comparison {
  const ranked = moves.map((m) => ({ m, name: san(m), win: winAfter(m) })).sort((a, b) => b.win - a.win || a.name.localeCompare(b.name));
  return { verdict: [ranking(ranked), sameEnd(ranked.map((r) => r.m))].filter(Boolean).join(' '), moves: endings(moves) };
}

function ranking(ranked: { name: string; win: number }[]): string {
  const top = ranked[0];
  if (!top || ranked.length < 2) return '';
  const every = ranked.length === 2 ? 'Both moves' : 'All of these moves';
  if (ranked.every((r) => r.win >= 97)) return `${every} are winning.`;
  if (ranked.every((r) => r.win <= 3)) return `${every} are losing.`;
  const equal = ranked.filter((r) => top.win - r.win <= EQUAL).map((r) => r.name);
  const out = [equal.length > 1 ? `${list(equal)} are about equal.` : `${top.name} is the strongest.`];
  const behind = new Map<string, string[]>();
  for (const r of ranked) {
    const gap = top.win - r.win;
    if (gap <= EQUAL) continue;
    const how = gap <= THRESHOLDS.good * 100 ? 'a little weaker' : gap <= THRESHOLDS.inaccuracy * 100 ? 'weaker' : gap <= THRESHOLDS.mistake * 100 ? 'clearly weaker' : 'much weaker';
    behind.set(how, [...(behind.get(how) ?? []), r.name]);
  }
  for (const [how, names] of behind) out.push(`${list(names)} ${names.length > 1 ? 'are' : 'is'} ${how}.`);
  return out.join(' ');
}

/** Two moves whose best lines meet are often a matter of move order. */
function sameEnd(moves: MoveExplanation[]): string {
  const reached = moves.map((m) => new Set(pvPositions(m.fen, lineOf(m)).slice(1).map((p) => fenKey(fenOf(p)))));
  for (let i = 0; i < moves.length; i++) {
    for (let j = i + 1; j < moves.length; j++) {
      if ([...reached[i]!].some((k) => reached[j]!.has(k))) return `The best lines after ${list([san(moves[i]!), san(moves[j]!)])} reach the same position.`;
    }
  }
  return '';
}

/** What changes by the end of each line, leaving out what they all have in common. */
function endings(moves: readonly MoveExplanation[]): ComparedMove[] {
  const all = moves.map(ending);
  const compared = all.filter((e) => e.endPly > 0);
  const common = new Set(compared.length > 1 ? compared[0]!.notes.filter((n) => compared.every((e) => e.notes.includes(n))) : []);
  return all.map((e) => {
    const notes = e.notes.filter((n) => !common.has(n));
    return { notes, endPly: notes.length ? e.endPly : 0 };
  });
}

function ending(m: MoveExplanation): ComparedMove {
  // A mate or a finished game says it all in the evaluation.
  if (m.after.terminal || m.after.lines[0]?.mateWhite !== undefined) return { notes: [], endPly: 0 };
  const line = lineOf(m);
  const positions = pvPositions(m.fen, line);
  const { net, plies, final } = lineMaterial(m.fen, line, LINE_PLIES);
  const start = positions[0];
  if (!start || !final || plies < 2) return { notes: [], endPly: 0 };
  const them = m.facts.side === 'White' ? 'Black' : 'White';
  const points = Math.abs(net) === 1 ? '1 point' : `${Math.abs(net)} points`;
  const notes = net === 0 ? [] : [`${net > 0 ? m.facts.side : them} gains ${points} of material`];

  // The first tactic that wins something after the move itself, which the move's own text covers.
  for (let i = 1; i < plies; i++) {
    const fen = fenOf(positions[i]!);
    const motif = primaryMotif(
      tagMove(fen, line[i]!, line.slice(i + 1), { prevUci: line[i - 1], prevCaptured: capturedRole(fenOf(positions[i - 1]!), line[i - 1]!) }).filter((x) => x.kind !== 'hanging' && (x.gain ?? 0) >= 2),
    );
    const does = motif && motifPhrase(motif);
    if (!does) continue;
    const [, turn, , , , full] = fen.split(' ');
    notes.push(`${full}${turn === 'w' ? '.' : '…'} ${sanOfUci(fen, line[i]!)} ${does}`);
    break;
  }

  for (const color of ['white', 'black'] as const) {
    const was = pawnStructure(start.board, color);
    const is = pawnStructure(final.board, color);
    const files = (kind: keyof typeof was) => {
      const before = new Set(was[kind].map((sq) => sq & 7));
      return [...new Set(is[kind].map((sq) => sq & 7))].filter((f) => !before.has(f)).sort().map((f) => 'abcdefgh'[f]!);
    };
    const side = color === 'white' ? 'White' : 'Black';
    for (const f of files('passed')) notes.push(`${side} gets a passed ${f}-pawn`);
    const doubled = files('doubled');
    for (const f of files('isolated').filter((x) => !doubled.includes(x))) notes.push(`${side} gets an isolated ${f}-pawn`);
    for (const f of doubled) notes.push(`${side} gets doubled ${f}-pawns`);
  }
  return { notes, endPly: plies };
}
