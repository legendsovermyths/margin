import { describe, expect, it } from 'vitest';
import { lineMoves } from '../analysis/variation';
import { INITIAL_FEN, fenKey } from '../chess/position';
import type { EngineEval } from '../types';
import { terminalEval } from '../uci/terminal';
import { explainMove } from './explainMove';

type Line = { cp?: number; mate?: number; pv: string };

/** An engine that knows only the positions of the test. */
function engine(known: [fen: string, lines: Line[]][]) {
  const asked: string[] = [];
  const evaluate = async (fens: string[]): Promise<EngineEval[]> =>
    fens.map((fen) => {
      asked.push(fen);
      const t = terminalEval(fen);
      if (t) return t;
      const lines = known.find(([f]) => fenKey(f) === fenKey(fen))?.[1] ?? [{ cp: 0, pv: '' }];
      return {
        engine: 'test',
        version: '1',
        limits: { nodes: 1 },
        multipv: 3,
        depth: 20,
        lines: lines.map((l, i) => ({ rank: i + 1, depth: 20, cpWhite: l.mate === undefined ? l.cp : undefined, mateWhite: l.mate, pvUci: l.pv.split(' ').filter(Boolean) })) as EngineEval['lines'],
      };
    });
  return { evaluate, asked };
}

describe('explainMove', () => {
  it('names the threat a move answers', async () => {
    const earlier = lineMoves(INITIAL_FEN, ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4']);
    const fen = earlier.at(-1)!.fen;
    const after = lineMoves(fen, ['g7g6'])[0]!.fen;
    const { evaluate } = engine([
      [fen, [{ cp: -20, pv: 'g7g6 h5f3 g8f6' }]],
      [after, [{ cp: -20, pv: 'h5f3 g8f6' }]],
      [fen.replace(' b ', ' w '), [{ mate: 1, pv: 'h5f7' }]],
    ]);
    const r = await explainMove({ fen, uci: 'g7g6', earlier }, { evaluate });
    expect(r!.text).toContain('answers the threat of mate with Qxf7#');
    expect(r!.text).not.toMatch(/\byou/i);
  });

  it('works on a set-up position with no moves before it', async () => {
    const fen = '4k3/8/8/8/8/8/3r4/R3K3 w - - 0 1';
    const after = lineMoves(fen, ['e1d2'])[0]!.fen;
    const { evaluate, asked } = engine([
      [fen, [{ cp: 600, pv: 'e1d2 e8d7' }]],
      [after, [{ cp: 600, pv: 'e8d7' }]],
    ]);
    const r = await explainMove({ fen, uci: 'e1d2', earlier: [] }, { evaluate });
    expect(r!.facts).toMatchObject({ took: 'rook', side: 'White' });
    // A capture isn't credited with answering threats, so no free-move search is made.
    expect(asked).toHaveLength(2);
  });

  it('says a stalemating move throws the win away', async () => {
    const fen = '7k/5Q2/8/6K1/8/8/8/8 w - - 0 1';
    const { evaluate } = engine([[fen, [{ mate: 3, pv: 'f7e7 h8g8 g5g6 g8h8 e7h7' }]]]);
    const r = await explainMove({ fen, uci: 'g5g6', earlier: [] }, { evaluate });
    expect(r!.text).toMatch(/^This is stalemate: Black has no legal move.*Better was Qe7/);
  });

  it('refuses illegal moves', async () => {
    expect(await explainMove({ fen: INITIAL_FEN, uci: 'e2e5', earlier: [] }, engine([]))).toBeUndefined();
  });
});
