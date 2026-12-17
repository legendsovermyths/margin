import type { Role } from 'chessops/types';
import { parseSquare as ps } from 'chessops/util';
import type { AnalysisPass } from '../types';
import { imbalances, materialOf, pawnStructure, type ImbalanceFlag } from '../../chess/material';
import { positionFromFen } from '../../chess/position';
import type { PhaseOutput } from './phase';

export interface MaterialPoint {
  /** White points − black points. */
  balance: number;
  white: number;
  black: number;
  pieces: number;
}

export interface ImbalanceSpan {
  side: 'w' | 'b' | 'both';
  flag: ImbalanceFlag;
  /** Position indices [from, to] inclusive. */
  from: number;
  to: number;
}

export interface StructureSnapshot {
  at: number;
  label: string;
  white: { isolated: number; doubled: number; passed: number };
  black: { isolated: number; doubled: number; passed: number };
}

export interface MaterialOutput {
  series: MaterialPoint[];
  /** Pieces each side has captured over the game, by role. */
  captured: { w: Partial<Record<Role, number>>; b: Partial<Record<Role, number>> };
  imbalances: ImbalanceSpan[];
  structure: StructureSnapshot[];
}

const parseSquare = (s: string) => ps(s)!;

export const materialPass: AnalysisPass<MaterialOutput> = {
  id: 'material',
  label: 'Material',
  version: 1,
  requires: ['phase'],
  async run(ctx) {
    const fens = [ctx.game.initialFen, ...ctx.plies.map((p) => p.fenAfter)];
    const boards = fens.map((f) => positionFromFen(f).board);
    const series: MaterialPoint[] = boards.map((b) => {
      const m = materialOf(b);
      return { balance: m.balance, white: m.white.points, black: m.black.points, pieces: m.pieceCount };
    });

    const captured: MaterialOutput['captured'] = { w: {}, b: {} };
    ctx.plies.forEach((p, i) => {
      if (!p.isCapture) return;
      const before = boards[i]!;
      const to = parseSquare(p.uci.slice(2, 4));
      let role = before.getRole(to);
      if (!role && before.getRole(parseSquare(p.uci.slice(0, 2))) === 'pawn') role = 'pawn'; // en passant
      if (!role) return;
      const side = captured[p.color];
      side[role] = (side[role] ?? 0) + 1;
    });

    const spans: ImbalanceSpan[] = [];
    const open = new Map<string, ImbalanceSpan>();
    boards.forEach((b, i) => {
      const m = materialOf(b);
      const flags = imbalances(m, b);
      const current = new Set<string>();
      const add = (side: ImbalanceSpan['side'], flag: ImbalanceFlag) => {
        const key = `${side}:${flag}`;
        current.add(key);
        const s = open.get(key);
        if (s) s.to = i;
        else {
          const ns = { side, flag, from: i, to: i };
          open.set(key, ns);
          spans.push(ns);
        }
      };
      flags.white.forEach((f) => add('w', f));
      flags.black.forEach((f) => add('b', f));
      flags.shared.forEach((f) => add('both', f));
      for (const k of [...open.keys()]) if (!current.has(k)) open.delete(k);
    });

    const phase = ctx.get<PhaseOutput>('phase');
    const marks: [number, string][] = [];
    if (phase.middlegameStart !== undefined && phase.middlegameStart > 0) marks.push([phase.middlegameStart, 'End of opening']);
    if (phase.endgameStart !== undefined && phase.endgameStart > 0 && phase.endgameStart !== phase.middlegameStart)
      marks.push([phase.endgameStart, 'Start of endgame']);
    marks.push([boards.length - 1, 'Final position']);
    const structure = marks.map(([at, label]) => {
      const b = boards[at]!;
      const count = (c: 'white' | 'black') => {
        const s = pawnStructure(b, c);
        return { isolated: s.isolated.length, doubled: s.doubled.length, passed: s.passed.length };
      };
      return { at, label, white: count('white'), black: count('black') };
    });

    // Only report imbalances that last at least two plies (ignore mid-exchange snapshots).
    return { series, captured, imbalances: spans.filter((s) => s.to - s.from >= 2), structure };
  },
};
