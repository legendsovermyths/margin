import { describe, expect, it } from 'vitest';
import { INITIAL_FEN } from '../chess/position';
import { gotoVariation, playMove, stepVariation, variationFen, variationLabels, type Variation } from './variation';

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

function start(uci: string, ctx: { cursor: number; gameFen: string; gameNext?: string } = { cursor: 0, gameFen: INITIAL_FEN, gameNext: 'e2e4' }): Variation {
  const r = playMove(undefined, ctx, uci);
  if (r.kind !== 'variation') throw new Error(r.kind);
  return r.variation;
}

describe('review variations', () => {
  it('playing the game move steps the game instead of branching', () => {
    expect(playMove(undefined, { cursor: 0, gameFen: INITIAL_FEN, gameNext: 'e2e4' }, 'e2e4')).toEqual({ kind: 'game' });
  });

  it('any other move branches from the shown ply', () => {
    const v = start('d2d4');
    expect(v.fromPly).toBe(0);
    expect(v.at).toBe(1);
    expect(v.moves[0]).toMatchObject({ uci: 'd2d4', san: 'd4', capture: false, check: false });
    expect(variationFen(v, INITIAL_FEN)).toBe(v.moves[0]!.fen);
  });

  it('rejects illegal moves', () => {
    expect(playMove(undefined, { cursor: 0, gameFen: INITIAL_FEN }, 'e2e5').kind).toBe('illegal');
  });

  it('replaying the next move steps forward; a new move truncates the rest', () => {
    let v = start('d2d4');
    for (const u of ['d7d5', 'c2c4']) v = (playMove(v, { cursor: 0, gameFen: INITIAL_FEN }, u) as { variation: Variation }).variation;
    v = stepVariation(v, -1)!;
    v = stepVariation(v, -1)!;
    expect(v.at).toBe(1);
    const same = playMove(v, { cursor: 0, gameFen: INITIAL_FEN }, 'd7d5') as { variation: Variation };
    expect(same.variation.moves.map((m) => m.san)).toEqual(['d4', 'd5', 'c4']);
    expect(same.variation.at).toBe(2);
    const other = playMove(v, { cursor: 0, gameFen: INITIAL_FEN }, 'g8f6') as { variation: Variation };
    expect(other.variation.moves.map((m) => m.san)).toEqual(['d4', 'Nf6']);
  });

  it('stepping back past the first move leaves the variation', () => {
    const v = start('d2d4');
    expect(stepVariation(v, -1)).toBeUndefined();
    expect(stepVariation(v, 1)!.at).toBe(1);
    expect(gotoVariation(v, 9).at).toBe(1);
  });

  it('castling by dragging the king onto the rook is normalised', () => {
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    const v = start('e1h1', { cursor: 4, gameFen: fen, gameNext: 'a1a2' });
    expect(v.moves[0]).toMatchObject({ uci: 'e1g1', san: 'O-O' });
    expect(playMove(undefined, { cursor: 4, gameFen: fen, gameNext: 'e1g1' }, 'e1h1')).toEqual({ kind: 'game' });
  });

  it('flags captures, en passant, checks and mates', () => {
    const ep = start('e5d6', { cursor: 0, gameFen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', gameNext: 'e1e2' });
    expect(ep.moves[0]).toMatchObject({ san: 'exd6', capture: true });
    const mate = start('d1h5', { cursor: 0, gameFen: 'rnbqkbnr/ppppp2p/5p2/6p1/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3' });
    expect(mate.moves[0]).toMatchObject({ san: 'Qh5#', check: true, mate: true });
  });

  it('labels move numbers like a scoresheet', () => {
    const r = playMove(undefined, { cursor: 1, gameFen: AFTER_E4 }, 'c7c5') as { variation: Variation };
    let v = r.variation;
    for (const u of ['g1f3', 'd7d6']) v = (playMove(v, { cursor: 1, gameFen: AFTER_E4 }, u) as { variation: Variation }).variation;
    expect(variationLabels(v)).toEqual(['1…', '2.', '']);
  });
});
