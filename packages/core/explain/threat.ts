import type { Color as CColor } from 'chessops/types';
import { capturedRole, lineMaterial } from '../chess/line';
import { nullMoveFen } from '../analysis/tree';
import { pvToSan, tryPositionFromFen } from '../chess/position';
import { duelPosition, evalPosition, type EvalPosition } from '../engine/requests';
import { INTERACTIVE_NODES, type EngineEval, type EngineLine } from '../types';
import { PIECE } from './phrases';
import { keptCaptures } from './reasons';

/**
 * "What's the threat?": what the other side can do to the reader. On the
 * opponent's turn that is what they can play now; on the reader's own turn,
 * what they would do with another move, found in the same position with the
 * turn handed back. Without a reader it is about the side that just moved. A single search
 * names a threat that isn't there about 1 time in 7, so a threat is named when a second,
 * deeper search of that move agrees, and "no threat" is said when two searches
 * find none. In between it says it isn't sure.
 */
export interface Threat {
  text: string;
  /** The threatening move (UCI), when there is one. */
  uci?: string;
  /** The side that threatens. */
  side: CColor;
}

const CHECK_NODES = 2_000_000;

/** What a line surely wins for the side to move: a mate, or points of material. */
function winsBy(fen: string, line: EngineLine | undefined): { mate?: number; net: number } {
  if (!line?.pvUci.length) return { net: 0 };
  const white = fen.split(' ')[1] === 'w';
  if (line.mateWhite !== undefined) {
    const m = white ? line.mateWhite : -line.mateWhite;
    return m > 0 ? { mate: m, net: 0 } : { net: 0 };
  }
  return { net: Math.min(...[8, 10].map((n) => lineMaterial(fen, line.pvUci, n).net)) };
}

/** `evaluate` searches one position with a node budget. */
export async function findThreat(fen: string, evaluate: (p: EvalPosition, nodes: number) => Promise<EngineEval>, me?: CColor): Promise<Threat | undefined> {
  const now = tryPositionFromFen(fen);
  if (!now || now.isEnd()) return undefined;
  /** It is the threatening side's turn already. */
  const theirs = !!me && now.turn !== me;
  const passed = theirs ? fen : nullMoveFen(fen);
  if (!passed) return { text: "It's check, so that comes first.", side: now.turn === 'white' ? 'black' : 'white' };
  const pos = tryPositionFromFen(passed)!;
  const here = evalPosition(passed);
  const quick = (await evaluate(here, INTERACTIVE_NODES)).lines[0];
  const uci = quick?.pvUci[0];
  if (!quick || !uci) return undefined;
  const first = winsBy(passed, quick);
  const named = first.mate !== undefined || first.net >= 1;
  const second = (await evaluate(named ? duelPosition(here, uci) : here, CHECK_NODES)).lines[0];
  const then = winsBy(passed, second);

  const side = pos.turn;
  const who = me ? 'Your opponent' : side === 'white' ? 'White' : 'Black';
  const say = (what: string, verb = theirs ? 'can play' : 'threatens'): Threat => ({ text: `${who} ${verb} ${what}`, uci, side });
  const san = pvToSan(passed, quick.pvUci, 1)[0]!;

  if (!named) {
    if (then.mate === undefined && then.net < 1) return { text: theirs ? 'Nothing your opponent can win stands out.' : 'No threat stands out.', side };
    const u = second!.pvUci[0]!;
    return { text: `Nothing is certain, but keep an eye on ${pvToSan(passed, second!.pvUci, 1)[0]}.`, uci: u, side };
  }
  if (first.mate !== undefined && then.mate !== undefined) return then.mate === 1 ? say(`${san}, checkmate.`) : say(`mate in ${then.mate}, starting with ${san}.`, theirs ? 'has' : 'threatens');
  // A mate found by one search and material by the other: only the material is sure.
  const net = Math.min(first.mate !== undefined ? 9 : first.net, then.mate !== undefined ? 9 : then.net);
  // A pawn that isn't simply taken is too little to be sure of.
  if (net < 1 || (net === 1 && capturedRole(passed, uci) !== 'pawn')) return { text: `Nothing is certain, but keep an eye on ${san}.`, uci, side };
  const lines = [quick, second!].filter((l) => l.mateWhite === undefined);
  const won = keptCaptures(passed, lines[0]!.pvUci, 8, side).find((k) => k.ply === 0 && Math.abs(k.value - net) <= 1);
  if (won && lines.every((l) => keptCaptures(passed, l.pvUci, 8, side).some((k) => k.ply === 0))) {
    return say(`${san}, which wins the ${PIECE[won.piece.role]} on ${won.piece.square}${won.forRole ? ` for the ${PIECE[won.forRole]}` : ''}.`);
  }
  if (net === 1) return say(`${san}, which wins the pawn on ${uci.slice(2, 4)}.`);
  return say(`${san}, which wins ${net === 2 ? 'at least a pawn' : 'material'}.`);
}
