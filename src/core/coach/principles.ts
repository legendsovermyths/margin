import type { Color, Ply } from '@shared/types';
import type { Classification } from '../classify/classify';
import type { ExplainFacts } from '../explain/facts';
import { tryPositionFromFen } from '../chess/position';
import type { MaterialOutput } from '../pipeline/passes/material';
import type { TimeOutput } from '../pipeline/passes/time';

/**
 * General chess principles the coach may mention. The list is fixed and
 * vetted; each principle has a deterministic trigger over the game's facts,
 * and the coach may only use a principle (and the vocabulary it licenses)
 * when its trigger fired for that side.
 */
export type PrincipleId =
  | 'develop-pieces'
  | 'early-queen'
  | 'castle-early'
  | 'blunder-check'
  | 'opponent-threats'
  | 'look-for-mate'
  | 'punish-errors'
  | 'time-management'
  | 'trade-when-ahead';

export const PRINCIPLES: Record<PrincipleId, { text: string; terms: string[] }> = {
  'develop-pieces': { text: 'Bring the knights and bishops into play early; pieces left at home cannot help.', terms: ['development'] },
  'early-queen': { text: 'Bringing the queen out early lets the opponent develop while attacking it.', terms: ['development', 'initiative'] },
  'castle-early': { text: 'Castling early gets the king out of the centre before the position opens up.', terms: ['castle', 'king safety', 'center'] },
  'blunder-check': { text: 'Before each move, check what the opponent can capture or attack next.', terms: ['hanging'] },
  'opponent-threats': { text: 'After every opponent move, ask what it threatens.', terms: [] },
  'look-for-mate': { text: 'Look at every check first; forced mates hide behind them.', terms: ['mate'] },
  'punish-errors': { text: 'When the opponent errs, look for the capture or tactic that punishes it.', terms: ['hanging'] },
  'time-management': { text: 'Save the clock for the critical moments; quick moves in sharp positions are costly.', terms: [] },
  'trade-when-ahead': { text: 'When ahead in material, trading pieces makes the win easier.', terms: [] },
};

export interface PrincipleHit {
  id: PrincipleId;
  color: Color;
  /** Plies (indices into the game's plies) the principle is about; empty for whole-game principles. */
  plies: number[];
}

export interface PrincipleInput {
  plies: Ply[];
  classes: Classification[];
  facts: ExplainFacts[];
  result: string;
  time?: TimeOutput;
  material?: MaterialOutput;
}

const ERROR = new Set(['mistake', 'blunder']);
const HOME_MINORS: Record<Color, [number, 'knight' | 'bishop'][]> = {
  w: [[1, 'knight'], [6, 'knight'], [2, 'bishop'], [5, 'bishop']],
  b: [[57, 'knight'], [62, 'knight'], [58, 'bishop'], [61, 'bishop']],
};

function minorsAtHome(fen: string, color: Color): number {
  const pos = tryPositionFromFen(fen);
  if (!pos) return 0;
  const c = color === 'w' ? 'white' : 'black';
  return HOME_MINORS[color].filter(([sq, role]) => {
    const p = pos.board.get(sq);
    return !!p && p.role === role && p.color === c;
  }).length;
}

function kingAtHome(fen: string, color: Color): boolean {
  const pos = tryPositionFromFen(fen);
  return pos?.board.kingOf(color === 'w' ? 'white' : 'black') === (color === 'w' ? 4 : 60);
}

function queensOn(fen: string): boolean {
  const pos = tryPositionFromFen(fen);
  return !!pos && pos.board.queen.size() === 2;
}

const TACTIC = new Set(['fork', 'pin', 'skewer', 'discovered-attack', 'discovered-check', 'double-check', 'mate-threat', 'mate']);

/** Which principles the game's facts support, per side. */
export function detectPrinciples(i: PrincipleInput): PrincipleHit[] {
  const out: PrincipleHit[] = [];
  for (const color of ['w', 'b'] as Color[]) {
    const mine = i.plies.map((p, k) => ({ p, k })).filter(({ p }) => p.color === color);
    const errors = mine.filter(({ k }) => ERROR.has(i.classes[k]?.cls ?? ''));
    const add = (id: PrincipleId, plies: number[] = []) => out.push({ id, color, plies });

    // Still two minor pieces at home after move 10, in a game where this side went wrong.
    const tenth = mine.find(({ p }) => p.moveNumber === 10);
    if (tenth && errors.length && minorsAtHome(tenth.p.fenAfter, color) >= 2) add('develop-pieces');

    // The queen moved twice in the first 8 moves with two minors undeveloped, then an early error.
    const earlyQueen = mine.filter(({ p }) => p.moveNumber <= 8 && p.san.startsWith('Q'));
    if (earlyQueen.length >= 2 && minorsAtHome(earlyQueen[1]!.p.fenBefore, color) >= 2 && errors.some(({ p }) => p.moveNumber <= 15))
      add(
        'early-queen',
        earlyQueen.map(({ k }) => k),
      );

    // King still in the centre after move 12 with queens on, and errors after that.
    const twelfth = mine.find(({ p }) => p.moveNumber === 12);
    if (twelfth && kingAtHome(twelfth.p.fenAfter, color) && queensOn(twelfth.p.fenAfter)) {
      const later = errors.filter(({ p }) => p.moveNumber > 12).map(({ k }) => k);
      if (later.length) add('castle-early', later);
    }

    // Two or more errors that left material to be taken.
    const leftMaterial = errors.filter(({ k }) => {
      const f = i.facts[k];
      return !!f && (!!f.loses || !!f.materialLost || f.threats.some((m) => (m.gain ?? 0) >= 2));
    });
    if (leftMaterial.length >= 2)
      add(
        'blunder-check',
        leftMaterial.map(({ k }) => k),
      );

    // An error that walked into a forced mate or a tactic.
    const walkedInto = errors.filter(({ k }) => {
      const f = i.facts[k];
      return !!f && (f.allowsMateIn !== undefined || f.threats.some((m) => TACTIC.has(m.kind)));
    });
    if (walkedInto.length)
      add(
        'opponent-threats',
        walkedInto.map(({ k }) => k),
      );

    const misses = mine.filter(({ k }) => i.classes[k]?.cls === 'miss');
    const mateMisses = misses.filter(({ k }) => i.facts[k]?.missedMateIn !== undefined || i.facts[k]?.fasterMateIn !== undefined);
    if (mateMisses.length)
      add(
        'look-for-mate',
        mateMisses.map(({ k }) => k),
      );
    const pieceMisses = misses.filter(({ k }) => !!i.facts[k]?.miss);
    if (pieceMisses.length)
      add(
        'punish-errors',
        pieceMisses.map(({ k }) => k),
      );

    // Errors made quickly or in time trouble.
    if (i.time?.hasClocks) {
      const fast = i.time.fastErrors.filter((e) => i.plies[e.ply]?.color === color && ERROR.has(e.cls));
      if (fast.length >= 2 || i.time.timeTrouble[color].errors >= 2)
        add(
          'time-management',
          fast.map((e) => e.ply),
        );
    }

    // Ahead by 3+ points for 10+ positions in a row, yet not winning the game.
    const won = (color === 'w' && i.result === '1-0') || (color === 'b' && i.result === '0-1');
    if (i.material && !won) {
      let run = 0;
      let best = 0;
      for (const pt of i.material.series) {
        const lead = color === 'w' ? pt.balance : -pt.balance;
        run = lead >= 3 ? run + 1 : 0;
        best = Math.max(best, run);
      }
      if (best >= 10) add('trade-when-ahead');
    }
  }
  return out;
}
