import { useEffect, useRef, useState } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key, Piece } from 'chessground/types';
import { INITIAL_FEN, tryPositionFromFen } from '@margin/core/chess/position';
import { parseFen } from 'chessops/fen';
import { Chess } from 'chessops/chess';
import { Button } from '../../design/components';
import { pieceUrl } from '../../design/pieces';
import { useApp } from '../../lib/appState';

const ROLES = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'] as const;
const CODE: Record<(typeof ROLES)[number], string> = { king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: 'P' };

type Tool = Piece | 'trash' | null;

/** Set up any position: drag or click pieces in, choose side to move and castling rights. */
export function BoardEditor({ initialFen, orientation, onDone, onCancel }: { initialFen: string; orientation: 'white' | 'black'; onDone(fen: string): void; onCancel(): void }) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [tool, setTool] = useState<Tool>(null);
  const toolRef = useRef<Tool>(null);
  toolRef.current = tool;
  const parts = initialFen.split(' ');
  const [turn, setTurn] = useState<'w' | 'b'>(parts[1] === 'b' ? 'b' : 'w');
  const [castling, setCastling] = useState<string>(parts[2] && parts[2] !== '-' ? parts[2] : '');
  const [boardFen, setBoardFen] = useState(parts[0] ?? '');
  const pieceSet = useApp((s) => s.settings?.pieceSet ?? 'cburnett');

  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, {
      fen: initialFen,
      orientation,
      coordinates: true,
      movable: { free: true, color: 'both' },
      draggable: { deleteOnDropOff: true },
      highlight: { lastMove: false },
      animation: { duration: 120 },
      events: {
        change: () => setBoardFen(api.current!.getFen()),
        select: (key: Key) => {
          const t = toolRef.current;
          if (!t || !api.current) return;
          const pieces = new Map<Key, Piece | undefined>();
          pieces.set(key, t === 'trash' ? undefined : t);
          api.current.setPieces(pieces);
          api.current.selectSquare(null);
          setBoardFen(api.current.getFen());
        },
      },
    });
    return () => api.current?.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setBoard = (fen: string) => {
    api.current?.set({ fen });
    setBoardFen(api.current?.getFen() ?? fen.split(' ')[0]!);
  };

  const fullFen = `${boardFen} ${turn} ${castling || '-'} - 0 1`;
  const error = validate(fullFen);

  const palette = (color: 'white' | 'black') => (
    <div className="ed-palette">
      {ROLES.map((role) => {
        const selected = tool && tool !== 'trash' && tool.role === role && tool.color === color;
        return (
          <button
            key={role}
            className={`ed-piece ${selected ? 'is-on' : ''}`}
            title={`${color} ${role}`}
            onMouseDown={(e) => {
              setTool({ role, color });
              api.current?.dragNewPiece({ role, color }, e.nativeEvent as unknown as MouseEvent);
            }}
          >
            <img src={pieceUrl(pieceSet, `${color === 'white' ? 'w' : 'b'}${CODE[role]}`)} alt="" draggable={false} />
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="editor">
      <div className="ed-board-col">
        {palette(orientation === 'white' ? 'black' : 'white')}
        <div className="board ed-board" ref={el} />
        {palette(orientation)}
      </div>
      <div className="ed-side">
        <h2 className="serif ed-title">Set up a position</h2>
        <p className="t-3 ed-help">Drag pieces from the rows above and below the board, or pick one and click squares. Drag a piece off the board to remove it.</p>
        <div className="ed-row">
          <button className={`ed-tool ${tool === 'trash' ? 'is-on' : ''}`} onClick={() => setTool(tool === 'trash' ? null : 'trash')}>
            Eraser
          </button>
          <button className={`ed-tool ${tool === null ? 'is-on' : ''}`} onClick={() => setTool(null)}>
            Move pieces
          </button>
        </div>
        <div className="ed-row">
          <Button size="sm" onClick={() => setBoard(INITIAL_FEN)}>
            Starting position
          </Button>
          <Button size="sm" onClick={() => setBoard('8/8/8/8/8/8/8/8 w - - 0 1')}>
            Clear board
          </Button>
        </div>
        <div className="ed-field">
          <span className="t-3">Side to move</span>
          <div className="ed-row">
            <button className={`ed-tool ${turn === 'w' ? 'is-on' : ''}`} onClick={() => setTurn('w')}>
              White
            </button>
            <button className={`ed-tool ${turn === 'b' ? 'is-on' : ''}`} onClick={() => setTurn('b')}>
              Black
            </button>
          </div>
        </div>
        <div className="ed-field">
          <span className="t-3">Castling</span>
          <div className="ed-row">
            {(
              [
                ['K', 'White O-O'],
                ['Q', 'White O-O-O'],
                ['k', 'Black O-O'],
                ['q', 'Black O-O-O'],
              ] as const
            ).map(([c, label]) => (
              <button
                key={c}
                className={`ed-tool ${castling.includes(c) ? 'is-on' : ''}`}
                onClick={() => setCastling((x) => ('KQkq'.split('').filter((k) => (k === c ? !x.includes(c) : x.includes(k))).join('')))}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="ed-field">
          <span className="t-3">FEN</span>
          <input
            className="field-input mono ed-fen selectable"
            value={fullFen}
            onChange={(e) => {
              const p = e.target.value.trim().split(/\s+/);
              if (p[0]) setBoard(p[0]);
              if (p[1] === 'w' || p[1] === 'b') setTurn(p[1]);
              if (p[2]) setCastling(p[2] === '-' ? '' : p[2]);
            }}
            spellCheck={false}
          />
        </div>
        {error && <p className="is-error ed-error">{error}</p>}
        <div className="ed-row ed-actions">
          <Button variant="quiet" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!!error} onClick={() => onDone(normalise(fullFen))}>
            Analyse this position
          </Button>
        </div>
      </div>
    </div>
  );
}

function validate(fen: string): string | undefined {
  const setup = parseFen(fen);
  if (setup.isErr) return 'This is not a valid board.';
  const pos = Chess.fromSetup(setup.value);
  if (pos.isErr) {
    const m = pos.error.message;
    if (m.includes('KINGS')) return 'Each side needs exactly one king.';
    if (m.includes('PAWNS_ON_BACKRANK')) return 'Pawns cannot stand on the first or last rank.';
    if (m.includes('OPPOSITE_CHECK')) return 'The side not to move is in check.';
    if (m.includes('IMPOSSIBLE_CHECK')) return 'This check could not arise in a game.';
    return 'This position is not legal.';
  }
  return undefined;
}

/** Drop castling rights the position cannot have (e.g. king or rook moved). */
function normalise(fen: string): string {
  const pos = tryPositionFromFen(fen);
  if (!pos) return fen;
  const parts = fen.split(' ');
  const rights = pos.castles.castlingRights;
  const keep = parts[2]!.split('').filter((c) => {
    const sq = { K: 7, Q: 0, k: 63, q: 56 }[c];
    return sq !== undefined && rights.has(sq);
  });
  parts[2] = keep.join('') || '-';
  return parts.join(' ');
}
