import { describe, expect, it } from 'vitest';
import { hangingAfter, tagMove } from './motifs';

const kinds = (fen: string, uci: string, pv: string[] = [], mateInAfter?: number) =>
  tagMove(fen, uci, pv, { mateInAfter }).map((m) => m.kind);

describe('tagMove', () => {
  it('detects a knight fork that wins material', () => {
    const fen = 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1';
    const ms = tagMove(fen, 'd5c7', ['e8d7', 'c7a8']);
    const fork = ms.find((m) => m.kind === 'fork');
    expect(fork).toBeDefined();
    expect(fork!.targets.map((t) => `${t.role}@${t.square}`).sort()).toEqual(['king@e8', 'rook@a8']);
    expect(fork!.gain).toBe(5);
    expect(fork!.lineSan).toEqual(['Nc7+', 'Kd7', 'Nxa8']);
  });
  it('does not call it a fork when the line does not win material', () => {
    expect(kinds('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7', ['e8d7', 'c7d5'])).not.toContain('fork');
  });
  it('detects back-rank mate and plain mate', () => {
    expect(kinds('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'a1a8')).toEqual(['back-rank-mate']);
    expect(kinds('k7/8/1K6/8/8/8/7Q/8 w - - 0 1', 'h2h8')).toEqual(['mate']);
  });
  it('detects an absolute pin', () => {
    expect(kinds('4k3/8/4n3/8/8/8/8/R6K w - - 0 1', 'a1e1', ['e8d7'])).toContain('pin');
  });
  it('detects a skewer', () => {
    const ms = tagMove('8/8/8/8/q3k3/8/8/6KR w - - 0 1', 'h1h4', ['e4d5', 'h4a4']);
    const sk = ms.find((m) => m.kind === 'skewer');
    expect(sk?.targets.map((t) => t.role)).toEqual(['king', 'queen']);
  });
  it('detects a discovered attack', () => {
    const ms = tagMove('4k2r/8/8/8/3N4/8/1B6/4K3 w - - 0 1', 'd4f5', ['e8d7', 'b2h8']);
    const d = ms.find((m) => m.kind === 'discovered-attack');
    expect(d?.by).toMatchObject({ role: 'bishop', square: 'b2' });
    expect(d?.targets[0]).toMatchObject({ role: 'rook', square: 'h8' });
  });
  it('detects discovered and double check', () => {
    expect(kinds('4k3/8/8/8/4N3/8/8/K3R3 w - - 0 1', 'e4c5', ['e8d8'])).toContain('discovered-check');
    expect(kinds('4k3/8/8/8/4N3/8/8/K3R3 w - - 0 1', 'e4f6', ['e8f7'])).toContain('double-check');
  });
  it('detects winning a hanging piece', () => {
    expect(kinds('4k3/8/8/3r4/8/4N3/8/4K3 w - - 0 1', 'e3d5', ['e8d7'])).toContain('hanging');
  });
  it('tags promotions and mate threats', () => {
    expect(kinds('8/P7/8/8/8/8/8/k6K w - - 0 1', 'a7a8n')).toContain('underpromotion');
    expect(kinds('8/P7/8/8/8/8/8/k6K w - - 0 1', 'a7a8q')).toContain('promotion');
    expect(kinds('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'g1f1', ['h7h6', 'a1a8'], 2)).toContain('mate-threat');
  });
  it('returns nothing for illegal input', () => {
    expect(tagMove('bad fen', 'e2e4', [])).toEqual([]);
    expect(tagMove('4k3/8/8/8/8/8/8/4K3 w - - 0 1', 'e2e4', [])).toEqual([]);
  });
});

describe('hangingAfter', () => {
  it('lists pieces the side that just moved left en prise', () => {
    // Black just played ...Rd5?? where the e3 knight can take it.
    expect(hangingAfter('4k3/8/8/3r4/8/4N3/8/4K3 w - - 0 1')).toEqual([{ role: 'rook', square: 'd5', color: 'b' }]);
  });
});

describe('noise filters', () => {
  it('a recapture is not "winning a hanging piece"', () => {
    // Black just played ...Bxe3; fxe3 recaptures.
    const fen = '4k3/8/8/8/8/4b3/5P2/4K3 w - - 0 1';
    expect(tagMove(fen, 'f2e3', [], { prevUci: 'c5e3' }).map((m) => m.kind)).not.toContain('hanging');
  });
  it('pawns are never reported as pinned', () => {
    expect(kinds('4k3/4p3/8/8/8/8/8/R6K w - - 0 1', 'a1e1', ['e8d7'])).not.toContain('pin');
  });

  it('taking a queen that just grabbed a pawn wins a hanging piece, not a recapture', () => {
    // 14. Qxe5 (a pawn) Nxe5 from a real game.
    const fen = '1r1qk2r/p1p3pp/2n1pn2/4Q3/3p4/8/PPP2PPP/RN2K1NR b KQk - 0 14';
    const ms = tagMove(fen, 'c6e5', [], { prevUci: 'c5e5', prevCaptured: 'pawn' });
    expect(ms.map((m) => m.kind)).toContain('hanging');
    const trade = tagMove(fen, 'c6e5', [], { prevUci: 'c5e5', prevCaptured: 'queen' });
    expect(trade.map((m) => m.kind)).not.toContain('hanging');
  });
});
