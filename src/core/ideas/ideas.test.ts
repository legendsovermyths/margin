import { describe, expect, it } from 'vitest';
import { parseSan } from 'chessops/san';
import { INITIAL_FEN, fenOf, positionFromFen, standardUci } from '../chess/position';
import type { Phase } from '../phase/divider';
import { detectIdeas, type IdeaKind } from './ideas';

/** Play SAN moves from `fen`; return the input for the last one. */
function lastMove(sans: string[], opts: { fen?: string; phase?: Phase; reply?: string } = {}) {
  const pos = positionFromFen(opts.fen ?? INITIAL_FEN);
  const ucis: string[] = [];
  let fenBefore = '';
  let moveNumber = pos.fullmoves;
  for (const san of sans) {
    fenBefore = fenOf(pos);
    moveNumber = pos.fullmoves;
    const m = parseSan(pos, san);
    if (!m) throw new Error(`illegal ${san}`);
    ucis.push(standardUci(pos, m));
    pos.play(m);
  }
  const color = sans.length % 2 === (positionFromFen(opts.fen ?? INITIAL_FEN).turn === 'white' ? 1 : 0) ? 'w' : 'b';
  const own = ucis.slice(0, -1).filter((_, k) => (sans.length - 1 - k) % 2 === 0);
  return detectIdeas({
    fenBefore,
    uci: ucis[ucis.length - 1]!,
    san: sans[sans.length - 1]!,
    color,
    moveNumber,
    phase: opts.phase ?? 'opening',
    ownEarlierUci: own,
    replyUci: opts.reply,
  });
}
const kinds = (sans: string[], opts?: Parameters<typeof lastMove>[1]): IdeaKind[] => lastMove(sans, opts).map((i) => i.kind);

describe('ideas', () => {
  it('development, and a bishop blocking its centre pawn', () => {
    expect(kinds(['e4', 'e5', 'Nf3'])).toContain('develops');
    const bd6 = lastMove(['e4', 'e5', 'Nf3', 'Bd6']);
    expect(bd6.map((i) => i.kind)).toEqual(expect.arrayContaining(['develops', 'blocks-centre-pawn']));
    expect(bd6.find((i) => i.kind === 'blocks-centre-pawn')?.target).toEqual({ role: 'pawn', square: 'd7' });
    expect(kinds(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'])).not.toContain('blocks-centre-pawn');
  });

  it('castling and centre pawns', () => {
    const c = lastMove(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O']);
    expect(c.find((i) => i.kind === 'castles')?.wing).toBe('king');
    expect(kinds(['e4'])).toContain('centre-pawn');
    expect(kinds(['e3'])).not.toContain('centre-pawn');
    expect(kinds(['e4', 'd5'])).toContain('centre-pawn');
  });

  it('an early queen and a piece moved twice', () => {
    expect(kinds(['e4', 'e5', 'Qh5'])).toContain('early-queen');
    expect(kinds(['e4', 'e5', 'Nf3', 'Nc6', 'Ng5'])).toContain('moves-twice');
    // Not when the piece is escaping an attack.
    const back = kinds(['e4', 'e5', 'Nf3', 'd6', 'Ng5', 'h6', 'Nf3']);
    expect(back).not.toContain('moves-twice');
    expect(back).toContain('retreats');
  });

  it('a king walk that gives up castling', () => {
    expect(kinds(['e4', 'e5', 'Ke2'])).toContain('king-walk');
    expect(kinds(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O'])).not.toContain('king-walk');
  });

  it('attacks a bigger piece, retreats, defends', () => {
    // A knight attacking a defended knight is not "attacking" anything worth mentioning.
    expect(kinds(['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Nd5'])).not.toContain('attacks');
    const att = lastMove(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);
    expect(att.find((i) => i.kind === 'attacks')?.target).toEqual({ role: 'bishop', square: 'b5' });
    expect(kinds(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4'])).toContain('retreats');
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4';
    expect(lastMove(['d4'], { fen }).find((i) => i.kind === 'defends')?.target).toEqual({ role: 'knight', square: 'e5' });
  });

  it('trades only when the engine takes back on the same square', () => {
    const fen = 'r2qkbnr/ppp2ppp/2n5/3pp3/3P2b1/4PN2/PPP1BPPP/RNBQK2R b KQkq - 1 5';
    expect(lastMove(['Bxf3'], { fen, reply: 'e2f3' }).find((i) => i.kind === 'trades')).toMatchObject({ piece: { role: 'bishop' }, target: { role: 'knight' } });
    expect(kinds(['Bxf3'], { fen, reply: 'd1d2' })).not.toContain('trades');
    expect(kinds(['exd4'], { fen, reply: 'e3d4' })).not.toContain('trades');
  });

  it('passed pawns and the king in the endgame', () => {
    const end = '8/8/4k3/8/3P4/8/5K2/8 w - - 0 1';
    expect(lastMove(['d5+'], { fen: end, phase: 'endgame' }).find((i) => i.kind === 'passed-pawn')?.fresh).toBe(false);
    expect(kinds(['Ke3'], { fen: end, phase: 'endgame' })).toContain('king-active');
    expect(kinds(['Kg2'], { fen: end, phase: 'endgame' })).not.toContain('king-active');
  });
});
