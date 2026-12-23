import type { EngineEval } from '../types';
import { capturedRole, lineMaterial } from '../chess/line';
import { fenOf, pvPositions, pvToSan, sanOfUci } from '../chess/position';
import { motifPhrase, primaryMotif } from '../explain/phrases';
import { forSide, lineWinWhite } from '../maths/winprob';
import { tagMove } from '../tactics/motifs';
import { describePieces, formatFor, tradeBetween } from './whyItWorks';

export interface Refutation {
  /** The opponent's best answer, to show on the board. */
  reply?: string;
  /** One sentence on what is wrong with the move. */
  text: string;
}

/**
 * Why a wrong puzzle move doesn't work, from the engine's answer to it. Every
 * part is read off the board or the engine line: a mate, material counted once
 * captures settle, the tactic behind the reply, or else the evaluation. It
 * never says what the right move is.
 */
export function refute(fen: string, uci: string, after: EngineEval): Refutation | undefined {
  const san = sanOfUci(fen, uci);
  const line = pvPositions(fen, [uci]);
  if (!san || line.length !== 2) return undefined;
  const solver = line[0]!.turn;
  const side = solver === 'white' ? 'w' : 'b';
  if (after.terminal === 'stalemate') return { text: `${san} is stalemate, so the game is drawn.` };
  if (after.terminal) return after.terminal === 'insufficient' ? { text: `${san} leaves too little material to win.` } : undefined;

  const top = after.lines[0];
  const reply = top?.pvUci[0];
  const afterFen = fenOf(line[1]!);
  const replySan = reply && pvToSan(afterFen, [reply])[0];
  if (!top || !reply || !replySan) return undefined;

  const mate = top.mateWhite === undefined ? undefined : side === 'w' ? top.mateWhite : -top.mateWhite;
  if (mate !== undefined && mate < 0) return { reply, text: replySan.endsWith('#') ? `${san} allows ${replySan}, checkmate.` : `${san} allows ${replySan} and mate in ${-mate}.` };
  if (mate !== undefined && mate > 0) return { reply, text: `${san} still mates, but more slowly.` };

  if (forSide(lineWinWhite(top), side) >= 70) return { reply, text: `${san} is good for you, but there is something much stronger.` };

  const { net, final } = lineMaterial(fen, [uci, ...top.pvUci]);
  if (net < 0) {
    const motif = primaryMotif(tagMove(afterFen, reply, top.pvUci.slice(1), { prevUci: uci, prevCaptured: capturedRole(fen, uci) }));
    const phrase = motif && motifPhrase(motif);
    const swap = final && tradeBetween(line[0]!, final, solver);
    // Name the pieces only when nothing came back and they add up to the material lost.
    const lost = swap && !swap.won.length && swap.lost.length && swap.points === net ? describePieces(swap.lost) : 'material';
    return { reply, text: phrase ? `${san} loses ${lost}: ${replySan} ${phrase}.` : `${san} loses ${lost} after ${replySan}.` };
  }
  return { reply, text: `${san} only keeps ${formatFor(top, solver)} for you after ${replySan}.` };
}
