import { makeSan } from 'chessops/san';
import { parseSan } from 'chessops/san';
import { parseComment, parsePgn, startingPosition } from 'chessops/pgn';
import type { Color, Game, GameResult, GameSource, Ply } from '@shared/types';
import { clockFromComment, parseTimeControl, timeClassOf, timeSpent } from './clocks';
import { fenKey, fenOf, legalMoveCount, standardUci } from './position';

export interface ParsedMove {
  san: string;
  uci: string;
  color: Color;
  fenBefore: string;
  fenAfter: string;
  clockMs?: number;
  isCheck: boolean;
  isCapture: boolean;
  isPromotion: boolean;
  isCastle: boolean;
  legalMoveCount: number;
}

export interface ParsedGame {
  headers: Record<string, string>;
  initialFen: string;
  moves: ParsedMove[];
  /** Present when the mainline stopped early because of an illegal/unparseable move. */
  error?: string;
}

/** Parse one or more games from PGN text. Only standard chess is supported. */
export function parsePgnGames(text: string): ParsedGame[] {
  const out: ParsedGame[] = [];
  for (const g of parsePgn(text)) {
    const headers: Record<string, string> = {};
    for (const [k, v] of g.headers) headers[k] = v;
    const variant = (headers.Variant ?? 'Standard').toLowerCase();
    if (variant !== 'standard' && variant !== 'from position' && variant !== 'chess') {
      out.push({ headers, initialFen: '', moves: [], error: `Unsupported variant: ${headers.Variant}` });
      continue;
    }
    const start = startingPosition(g.headers);
    if (start.isErr) {
      out.push({ headers, initialFen: '', moves: [], error: 'Invalid starting position' });
      continue;
    }
    const pos = start.value;
    const initialFen = fenOf(pos);
    const moves: ParsedMove[] = [];
    let error: string | undefined;
    for (const node of g.moves.mainlineNodes()) {
      const move = parseSan(pos, node.data.san);
      if (!move) {
        error = `Illegal move ${node.data.san} at ply ${moves.length + 1}`;
        break;
      }
      const fenBefore = fenOf(pos);
      const legalCount = legalMoveCount(pos);
      const san = makeSan(pos, move);
      const uci = standardUci(pos, move);
      const isCapture = san.includes('x');
      const color: Color = pos.turn === 'white' ? 'w' : 'b';
      pos.play(move);
      let clockMs: number | undefined;
      for (const c of node.data.comments ?? []) {
        clockMs = clockMs ?? clockFromComment(c);
        if (clockMs === undefined) {
          const parsed = parseComment(c);
          if (parsed.clock !== undefined) clockMs = Math.round(parsed.clock * 1000);
        }
      }
      moves.push({
        san,
        uci,
        color,
        fenBefore,
        fenAfter: fenOf(pos),
        clockMs,
        isCheck: pos.isCheck(),
        isCapture,
        isPromotion: san.includes('='),
        isCastle: san.startsWith('O-O'),
        legalMoveCount: legalCount,
      });
    }
    out.push({ headers, initialFen, moves, error });
  }
  return out;
}

/** Small, stable, non-cryptographic hash (FNV-1a 32-bit, hex). */
export function hashString(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function parseResult(r: string | undefined): GameResult {
  return r === '1-0' || r === '0-1' || r === '1/2-1/2' ? r : '*';
}

function parseDate(headers: Record<string, string>): number {
  const d = headers.UTCDate ?? headers.Date ?? '';
  const t = headers.UTCTime ?? headers.EndTime ?? headers.StartTime ?? '00:00:00';
  const m = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(d);
  if (!m) return 0;
  const tm = /^(\d{1,2}):(\d{2}):(\d{2})/.exec(t);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), tm ? Number(tm[1]) : 0, tm ? Number(tm[2]) : 0, tm ? Number(tm[3]) : 0);
}

export interface BuildOptions {
  source: GameSource;
  sourceId?: string;
  url?: string;
  pgn: string;
  playedAt?: number;
  timeClass?: Game['timeClass'];
  myUsername?: string;
}

/** Convert a parsed PGN game into the persisted Game + Ply records. */
export function buildGame(parsed: ParsedGame, opts: BuildOptions): { game: Game; plies: Ply[] } {
  const h = parsed.headers;
  const tc = parseTimeControl(h.TimeControl);
  const sourceId = opts.sourceId ?? hashString(opts.pgn);
  const id = `${opts.source}:${sourceId}`;
  const white = { name: h.White ?? 'White', rating: h.WhiteElo ? Number(h.WhiteElo) || undefined : undefined };
  const black = { name: h.Black ?? 'Black', rating: h.BlackElo ? Number(h.BlackElo) || undefined : undefined };
  let myColor: Color | undefined;
  if (opts.myUsername) {
    const u = opts.myUsername.toLowerCase();
    if (white.name.toLowerCase() === u) myColor = 'w';
    else if (black.name.toLowerCase() === u) myColor = 'b';
  }
  const firstMover: Color = parsed.moves[0]?.color ?? 'w';
  const spent = timeSpent(
    parsed.moves.map((m) => m.clockMs),
    tc,
    firstMover,
  );
  const plies: Ply[] = parsed.moves.map((m, i) => {
    const fullmove = Number(m.fenBefore.split(' ')[5] ?? '1') || 1;
    return {
      gameId: id,
      index: i,
      color: m.color,
      moveNumber: fullmove,
      san: m.san,
      uci: m.uci,
      fenBefore: m.fenBefore,
      fenAfter: m.fenAfter,
      fenKeyBefore: fenKey(m.fenBefore),
      fenKeyAfter: fenKey(m.fenAfter),
      clockMs: m.clockMs,
      timeSpentMs: spent[i],
      isCheck: m.isCheck,
      isCapture: m.isCapture,
      isPromotion: m.isPromotion,
      isCastle: m.isCastle,
      legalMoveCount: m.legalMoveCount,
    };
  });
  const game: Game = {
    id,
    source: opts.source,
    sourceId,
    url: opts.url ?? h.Link,
    white,
    black,
    result: parseResult(h.Result),
    termination: h.Termination,
    timeControl: tc,
    timeClass: opts.timeClass ?? timeClassOf(tc),
    playedAt: opts.playedAt ?? parseDate(h),
    initialFen: parsed.initialFen,
    pgn: opts.pgn,
    headers: h,
    myColor,
    importedAt: Date.now(),
    plyCount: plies.length,
  };
  return { game, plies };
}

/** Split a multi-game PGN into individual game texts (keeps original formatting). */
export function splitPgn(text: string): string[] {
  const normalised = text.replace(/\r\n?/g, '\n').trim();
  if (!normalised) return [];
  const parts = normalised.split(/\n\s*\n(?=\[Event\s)/);
  return parts.map((p) => p.trim()).filter(Boolean);
}
