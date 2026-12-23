import { describe, expect, it } from 'vitest';
import { highlight, inspectSquare } from './inspect';

const marks = (fen: string, kind: 'loose' | 'pins' | 'pawns') => highlight(fen, kind).marks.map((m) => `${m.square} ${m.tone}`).sort();

describe('inspectSquare', () => {
  it('names what attacks and defends a piece, cheapest first, and whether taking it pays', () => {
    // The Italian after 4. Ng5: the queen simply takes the knight.
    const fen = 'r1bqk1nr/pppp1ppp/2n5/2b1p1N1/2B1P3/8/PPPP1PPP/RNBQK2R b KQkq - 5 4';
    expect(inspectSquare(fen, 'g5')).toMatchObject({ name: 'Ng5', verdict: 'can be won', loose: true, attackers: [{ name: 'Qd8', held: false }], defenders: [] });
    expect(inspectSquare(fen, 'e4')).toMatchObject({ name: 'e4', verdict: 'is not attacked', defenders: [{ name: 'Ng5' }] });
    expect(inspectSquare(fen, 'f7')).toMatchObject({ verdict: 'can be won', attackers: [{ name: 'Bc4' }, { name: 'Ng5' }], defenders: [{ name: 'Ke8' }] });
    expect(inspectSquare(fen, 'd5')).toBeUndefined();
  });
  it('knows a defended piece is safe, and one worth less than its attacker too', () => {
    expect(inspectSquare('4k3/8/2n5/4p3/8/5N2/8/4K3 w - - 0 1', 'e5')).toMatchObject({ verdict: 'is safe: taking it gains nothing', loose: false });
  });
  it("doesn't count a defender that may not move, or an attacker that may not", () => {
    // The knight on e7 is pinned to its king, so it doesn't really defend d5.
    const pinnedDefender = '4k3/4n3/8/3p4/8/8/4R3/3RK3 w - - 0 1';
    expect(inspectSquare(pinnedDefender, 'd5')).toMatchObject({ verdict: 'can be won', defenders: [{ name: 'Ne7', held: true }] });
    // The knight on e3 is pinned by the rook and may not take on d5.
    const pinnedAttacker = '4r1k1/8/8/3p4/8/4N3/8/4K3 w - - 0 1';
    expect(inspectSquare(pinnedAttacker, 'd5')).toMatchObject({ verdict: 'is safe: nothing may take it', attackers: [{ name: 'Ne3', held: true }] });
  });
  it('treats the king as a king', () => {
    expect(inspectSquare('4k3/8/8/8/8/8/4R3/4K3 b - - 0 1', 'e8')).toMatchObject({ verdict: 'is in check', attackers: [{ name: 'Re2' }] });
  });
});

describe('highlight', () => {
  it('marks what can be won and what nothing defends', () => {
    expect(marks('r1bqk1nr/pppp1ppp/2n5/2b1p1N1/2B1P3/8/PPPP1PPP/RNBQK2R b KQkq - 5 4', 'loose')).toEqual(['c4 warn', 'c5 warn', 'f7 bad', 'g5 bad']);
    expect(highlight('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'loose')).toMatchObject({ marks: [], text: 'No loose pieces' });
  });
  it('marks pins to the king and to something worth more, not every piece in a row', () => {
    const fen = 'r1bqkb1r/ppp2ppp/2np1n2/1B2p1B1/4P3/5N2/PPPP1PPP/RN1QK2R b KQkq - 0 1';
    expect(marks(fen, 'pins')).toEqual(['c6 bad', 'f6 warn']);
    expect(highlight(fen, 'pins').text).toBe('Nc6 is pinned to the king, Nf6 is pinned to the queen');
    expect(marks('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'pins')).toEqual([]);
  });
  it('marks passed, isolated and doubled pawns', () => {
    expect(marks('4k3/pp3p2/8/3P4/8/2P5/2P3PP/4K3 w - - 0 1', 'pawns')).toEqual(['a7 good', 'c2 warn', 'c3 warn', 'd5 good', 'f7 warn', 'h2 good']);
  });
});
