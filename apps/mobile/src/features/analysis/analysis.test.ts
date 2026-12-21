import type { StudyRow } from '@margin/app/db/rows';
import { mainlinePath, nodeAt } from '@margin/core/analysis/tree';
import { INITIAL_FEN } from '@margin/core/chess/position';
import { boardPlace, compact, marginWin, newStudy, numberedLine, parseLoadInput, patchChapter, pgnFileName, resultShares, studyPgn, withChapter, withoutChapter } from './logic';
import { boardFen, editorFen, freeDests, movePiece, normalise, readFenInput, setSquare, toggleCastling, validate } from './editor';
import { parsePlacement } from '../../board/fen';

describe('loading a position or game', () => {
  it('fills in a bare FEN placement', () => {
    const r = parseLoadInput('8/8/4k3/8/8/4K3/4P3/8');
    expect(r.kind).toBe('fen');
    if (r.kind === 'fen') expect(r.root.fen).toBe('8/8/4k3/8/8/4K3/4P3/8 w - - 0 1');
  });

  it('rejects an illegal FEN', () => {
    expect(parseLoadInput('8/8/8/8/8/8/8/8 w - - 0 1')).toEqual({ kind: 'error', message: 'That FEN is not a legal position.' });
  });

  it('keeps PGN variations and comments, and titles the game by its players', () => {
    const r = parseLoadInput('[White "Ann"]\n[Black "Bo"]\n\n1. e4 c5 (1... e5 2. Nf3 {King pawn} Nc6) 2. Nf3 *');
    expect(r.kind).toBe('pgn');
    if (r.kind !== 'pgn') return;
    expect(r.title).toBe('Ann – Bo');
    const e4 = r.root.children[0]!;
    expect(e4.children.map((c) => c.san)).toEqual(['c5', 'e5']);
    expect(e4.children[1]!.children[0]!.comment).toBe('King pawn');
    expect(nodeAt(r.root, mainlinePath(r.root))!.san).toBe('Nf3');
  });

  it('says so when a PGN has no moves', () => {
    expect(parseLoadInput('hello')).toEqual({ kind: 'error', message: 'Could not read any moves from that PGN.' });
  });

  it('makes a safe file name', () => {
    expect(pgnFileName('Ann – Bo: Najdorf')).toBe('Ann_Bo_Najdorf.pgn');
  });
});

describe('engine lines', () => {
  it('numbers moves from either side', () => {
    expect(numberedLine(INITIAL_FEN, ['e2e4', 'e7e5', 'g1f3'])).toBe('1. e4 e5 2. Nf3');
    const afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    expect(numberedLine(afterE4, ['c7c5', 'g1f3'])).toBe('1… c5 2. Nf3');
  });
});

describe('explorer figures', () => {
  it('splits results into shares that add up to 100', () => {
    expect(resultShares(1, 1, 1)).toEqual({ w: 33, d: 33, b: 34 });
    expect(resultShares(0, 0, 0)).toEqual({ w: 0, d: 0, b: 0 });
  });

  it('abbreviates game counts', () => {
    expect([compact(950), compact(1234), compact(45_600), compact(2_345_678)]).toEqual(['950', '1.2k', '46k', '2.3M']);
  });
});

describe('studies', () => {
  let n = 0;
  const id = () => `id${++n}`;
  const base = (): StudyRow => newStudy('Openings', { name: 'Italian', pgn: '[Event "?"]\n[Result "*"]\n\n1. e4 *', orientation: 'black' }, 100, id);

  it('starts with one chapter and keeps the desktop shape', () => {
    const s = base();
    expect(Object.keys(s).sort()).toEqual(['chapters', 'createdAt', 'id', 'name', 'updatedAt']);
    expect(s.chapters).toHaveLength(1);
    expect(Object.keys(s.chapters[0]!).sort()).toEqual(['id', 'name', 'orientation', 'pgn']);
  });

  it('adds, patches and removes chapters, stamping the change', () => {
    let s = withChapter(base(), { id: 'c2', name: 'Chapter 2', pgn: '*', orientation: 'white' }, 200);
    expect(s.chapters.map((c) => c.name)).toEqual(['Italian', 'Chapter 2']);
    s = patchChapter(s, 'c2', { name: 'Najdorf' }, 300);
    expect(s.chapters[1]!.name).toBe('Najdorf');
    expect(s.updatedAt).toBe(300);
    s = withoutChapter(s, 'c2', 400);
    expect(s.chapters.map((c) => c.name)).toEqual(['Italian']);
  });

  it('exports every chapter tagged with the study name', () => {
    const s = withChapter(base(), { id: 'c2', name: 'Two "knights"', pgn: '[Event "?"]\n[Result "*"]\n\n1. e4 e5 *', orientation: 'white' }, 200);
    const pgn = studyPgn(s);
    expect(pgn).toContain('[Event "Openings: Italian"]\n[Result "*"]\n\n1. e4 *');
    expect(pgn).toContain(`[Event "Openings: Two 'knights'"]`);
  });
});

describe('board editor', () => {
  const start = parsePlacement(INITIAL_FEN);

  it('writes a placement back as FEN', () => {
    expect(boardFen(start)).toBe(INITIAL_FEN.split(' ')[0]);
    expect(boardFen(new Array(64).fill(null))).toBe('8/8/8/8/8/8/8/8');
  });

  it('moves, places and removes pieces', () => {
    const moved = movePiece(start, 12, 28); // e2-e4
    expect(boardFen(moved)).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR');
    const placed = setSquare(moved, 27, 'bQ');
    expect(placed[27]).toBe('bQ');
    expect(setSquare(placed, 27, 'bQ')[27]).toBeNull();
    expect(setSquare(placed, 0, null)[0]).toBeNull();
  });

  it('lets a piece go anywhere but onto its own side', () => {
    const d = freeDests(start);
    expect(d.get('e2')).toContain('e7');
    expect(d.get('e2')).not.toContain('d2');
    expect(d.get('e2')).toHaveLength(63 - 15);
  });

  it('explains illegal positions with the desktop wording', () => {
    expect(validate(editorFen('4k3/8/8/8/8/8/8/8', 'w', ''))).toBe('Each side needs exactly one king.');
    expect(validate(editorFen('4k3/8/8/8/8/8/8/P3K3', 'w', ''))).toBe('Pawns cannot stand on the first or last rank.');
    expect(validate(editorFen('4k3/8/8/8/8/8/4R3/4K3', 'w', ''))).toBe('The side not to move is in check.');
    expect(validate(editorFen('8/8/4k3/8/8/4K3/4P3/8', 'w', ''))).toBeUndefined();
  });

  it('drops castling rights the position cannot have', () => {
    expect(normalise('4k3/8/8/8/8/8/8/4K2R w KQkq - 0 1')).toBe('4k3/8/8/8/8/8/8/4K2R w K - 0 1');
    expect(toggleCastling('Kq', 'Q')).toBe('KQq');
    expect(toggleCastling('KQq', 'K')).toBe('Qq');
  });

  it('reads what it can from a typed FEN', () => {
    expect(readFenInput('8/8/4k3/8/8/4K3/4P3/8 b - - 0 1')).toEqual({ board: '8/8/4k3/8/8/4K3/4P3/8', turn: 'b', castling: '' });
    expect(readFenInput('rnbqkbnr/pp')).toEqual({});
  });
});

describe('the board frame strips', () => {
  it('says where the board is when no opening is known', () => {
    expect(boardPlace(INITIAL_FEN, INITIAL_FEN)).toBe('Starting position');
    expect(boardPlace(INITIAL_FEN, 'rnbqkbnr/pppppppp/8/8/8/P7/1PPPPPPP/RNBQKBNR b KQkq - 0 1')).toBe('Move 1');
    expect(boardPlace('8/8/4k3/8/8/4K3/4P3/8 w - - 0 1', '8/8/4k3/8/8/4K3/4P3/8 b - - 3 41')).toBe('Set-up position, move 41');
  });

  it('fills the margin from the engine, and decides it on checkmate', () => {
    expect(marginWin(undefined)).toBeUndefined();
    expect(marginWin({ fen: INITIAL_FEN, lines: [] })).toBeUndefined();
    expect(marginWin({ fen: INITIAL_FEN, lines: [{ rank: 1, cpWhite: 0, pvUci: [] }] })).toBe(50);
    expect(marginWin({ fen: '7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', lines: [], terminal: 'checkmate' })).toBe(100);
    expect(marginWin({ fen: '7K/6q1/6k1/8/8/8/8/8 w - - 0 1', lines: [], terminal: 'checkmate' })).toBe(0);
    expect(marginWin({ fen: '7k/8/6QK/8/8/8/8/8 b - - 0 1', lines: [], terminal: 'stalemate' })).toBe(50);
  });
});
