import { describe, expect, it } from 'vitest';
import { lineMoves } from '../analysis/variation';
import { INITIAL_FEN, fenKey } from '../chess/position';
import type { EngineEval } from '../types';
import { terminalEval } from '../uci/terminal';
import { compareMoves } from './compare';
import { explainMove, type MoveExplanation } from './explainMove';

type Candidate = { uci: string; cp?: number; mate?: number; pv: string };

/** Explain each candidate from `fen` with made-up evaluations (White's point of view). */
async function explained(fen: string, candidates: Candidate[]): Promise<MoveExplanation[]> {
  const line = (c: Candidate, pv: string) => ({ rank: 1, depth: 20, cpWhite: c.mate === undefined ? c.cp : undefined, mateWhite: c.mate, pvUci: pv.split(' ').filter(Boolean) });
  const known = new Map(candidates.map((c) => [fenKey(lineMoves(fen, [c.uci])[0]!.fen), line(c, c.pv)]));
  known.set(fenKey(fen), line(candidates[0]!, `${candidates[0]!.uci} ${candidates[0]!.pv}`));
  const evaluate = async (fens: string[]) =>
    fens.map((f): EngineEval => terminalEval(f) ?? ({ engine: 'test', version: '1', limits: { nodes: 1 }, multipv: 1, depth: 20, lines: [known.get(fenKey(f)) ?? { rank: 1, depth: 20, cpWhite: 0, pvUci: [] }] } as EngineEval));
  return Promise.all(candidates.map(async (c) => (await explainMove({ fen, uci: c.uci, earlier: [] }, { evaluate }))!));
}

describe('compareMoves', () => {
  it('groups moves that are about equal, and says the same in any order', async () => {
    const ms = await explained(INITIAL_FEN, [
      { uci: 'e2e4', cp: 30, pv: 'e7e5' },
      { uci: 'd2d4', cp: 25, pv: 'd7d5' },
      { uci: 'g2g4', cp: -150, pv: 'd7d5' },
    ]);
    const { verdict } = compareMoves(ms);
    expect(verdict).toBe('e4 and d4 are about equal. g4 is clearly weaker.');
    expect(compareMoves([ms[2]!, ms[1]!, ms[0]!]).verdict).toBe(verdict);
  });

  it("ranks from the mover's side", async () => {
    const fen = lineMoves(INITIAL_FEN, ['e2e4'])[0]!.fen;
    const ms = await explained(fen, [
      { uci: 'e7e5', cp: 30, pv: 'g1f3' },
      { uci: 'g7g5', cp: 160, pv: 'd2d4' },
    ]);
    expect(compareMoves(ms).verdict).toBe('e5 is the strongest. g5 is clearly weaker.');
  });

  it('notices two move orders of one line', async () => {
    const ms = await explained(INITIAL_FEN, [
      { uci: 'd2d4', cp: 25, pv: 'd7d5 c2c4' },
      { uci: 'c2c4', cp: 25, pv: 'd7d5 d2d4' },
    ]);
    const r = compareMoves(ms);
    expect(r.verdict).toContain('The best lines after c4 and d4 reach the same position.');
    expect(r.moves.every((m) => !m.notes.length && m.endPly === 0)).toBe(true);
  });

  it('tells what is different at the end of the lines', async () => {
    // Taking on d5 leaves Black an isolated pawn; the knight move simply loses the knight.
    const ms = await explained('4k3/pp3ppp/4p3/3p4/2P5/5N2/PP3PPP/4K3 w - - 0 1', [
      { uci: 'c4d5', cp: 50, pv: 'e6d5 e1d2' },
      { uci: 'f3g5', cp: 40, pv: 'e8e7 e1d2' },
    ]);
    const [take, jump] = compareMoves(ms).moves;
    expect(take!.notes).toEqual(['Black gets a passed d-pawn', 'Black gets an isolated d-pawn']);
    expect(jump!.notes).toEqual([]);
    expect(take!.endPly).toBe(3);
  });

  it('leaves ranking to the verdict, whatever grade a move got on its own', async () => {
    const ms = await explained(INITIAL_FEN, [
      { uci: 'a2a3', cp: 0, pv: 'd7d5' },
      { uci: 'h2h3', cp: 60, pv: 'd7d5' },
    ]);
    expect(compareMoves(ms).verdict).toMatch(/^h3 is the strongest/);
    expect(ms.map((m) => m.brief)).toEqual(['No single threat or tactic stands out.', 'No single threat or tactic stands out.']);
  });

  it('leaves the better move out of the text when both are on show', async () => {
    const [, bad] = await explained('4k3/8/8/3r4/8/8/8/R3K3 w - - 0 1', [
      { uci: 'a1a8', cp: 0, pv: 'e8e7' },
      { uci: 'a1a5', cp: -900, pv: 'd5a5' },
    ]);
    expect(bad!.text).toContain('Better was Ra8+');
    expect(bad!.brief).not.toContain('Better was');
    expect(bad!.brief).toContain('Rxa5');
  });
});
