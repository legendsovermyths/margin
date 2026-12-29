import type { Chess } from 'chessops/chess';
import { attacks, between } from 'chessops/attacks';
import type { Color as CColor, Role, Square } from 'chessops/types';
import { makeSquare, parseSquare, squareFile, squareRank } from 'chessops/util';
import { capturedRole, isCaptureMove, lineMaterial } from '../chess/line';
import { materialFor, PIECE_VALUE } from '../chess/material';
import { fenOf, legalMoveFromUci, pvPositions, pvToSan, sanOfUci, tryPositionFromFen } from '../chess/position';
import { attackersTo, see } from '../chess/see';
import { tagMove, type Motif, type PieceRef } from '../tactics/motifs';
import { primaryMotif } from './phrases';
import type { EngineEval } from '../types';
import { atMostGains, surelyGains, type Lines } from './agree';

/**
 * The reasons a move went wrong, each computed from the board and the
 * engine's lines and only present when true. Explanations (bubble.ts) say why
 * a move was an error using only these; the checker (validate.ts) rejects any
 * wording whose fact is missing.
 */

/** Engine lines are compared over this many plies from the position before the move, plus any captures still in progress. */
export const LINE_PLIES = 8;
/** Longest line quoted in an explanation. */
const MAX_QUOTE = 8;

/** A piece the move leaves to be taken: the engine's reply takes it, and the best move would have kept it. */
export interface LoosePiece {
  piece: PieceRef;
  /** moved: the move put it there. defender: the move took a defender away. other: something else changed (a line opened or closed). */
  cause: 'moved' | 'defender' | 'other';
  replySan: string;
  /** The piece that takes it is taken back: "wins it for the knight". */
  forRole?: Role;
}

/** A piece that was already under attack before the move, the move didn't save it, and the reply takes it. */
export interface IgnoredThreat {
  piece: PieceRef;
  /** The opponent's previous move, when that move created the attack. */
  bySan?: string;
  /** That move's piece attacks this one directly (rather than opening a line to it). */
  direct: boolean;
  replySan: string;
  /** The piece that takes it is taken back. */
  forRole?: Role;
}

/** The move vacated a square on the line the reply then uses against the king. */
export interface OpenedLine {
  line: 'file' | 'rank' | 'diagonal';
  /** The piece that moved off the line, named by where it stood ("the d-pawn", "the knight"). */
  moved: PieceRef;
  replySan: string;
  /** The reply pins this piece to the king (it is worth at least two points more than the pinner). */
  pinned?: PieceRef;
  /** The reply gives check along the opened line. */
  check: boolean;
}

/** What the opponent threatens after the engine's reply: found by letting them move twice (the threat check pass). */
export interface ThreatFact {
  replySan: string;
  /** The threat line from the position after the reply, starting with the threatening move. */
  lineSan: string[];
  mateIn?: number;
  /** Material the threat wins (points), once captures settle. */
  gain?: number;
  motif?: Motif;
  /** The piece the threat wins, when the gain matches it. */
  wins?: PieceRef;
  winsFor?: Role;
}

/** A pawn push in front of a castled king, after which the reply lands next to the king or checks it. */
export interface KingCover {
  pawnFile: string;
  landingSan: string;
  check: boolean;
}

/** The best line wins material the move played doesn't. */
export interface MissedWin {
  /** Material the best line wins (points). */
  net: number;
  /** The piece it wins, when the gain matches it. */
  wins?: PieceRef;
  /** Given back for it. */
  winsFor?: Role;
  /** It falls later in the line, not on the best move itself. */
  winsLater?: boolean;
  /** The best move attacks this piece, and the best line then takes it. */
  attacks?: { piece: PieceRef; undefended: boolean };
}

/** A piece that is attacked and has nowhere safe to go, and that the lines then take. */
export interface Trapped {
  piece: PieceRef;
  /** The move that traps it: the engine's reply, or the better move. */
  bySan: string;
  /** The better move would have trapped one of theirs; otherwise the move played lets one be trapped. */
  missed: boolean;
}

/** Material the engine's reply line wins, less what the move itself captured, and that line (SAN, from the position after the move). */
export interface LineLoss {
  net: number;
  lineSan: string[];
}

/** What the better move would have done about the problem. */
export interface BetterDoes {
  kind: 'protects' | 'moves' | 'covers';
  piece?: PieceRef;
  square?: string;
}

export interface Reasons {
  /** Material over LINE_PLIES of each line, from before the move, for the mover. */
  lineNet?: { best: number; played: number };
  loose?: LoosePiece;
  ignoredThreat?: IgnoredThreat;
  opensLine?: OpenedLine;
  threat?: ThreatFact;
  kingCover?: KingCover;
  trapped?: Trapped;
  missedWin?: MissedWin;
  lineLoss?: LineLoss;
  betterDoes?: BetterDoes;
  /** The best line and the line after the move come out level in material: the mover's moves in the best line (SAN), the engine's plan. */
  plan?: string[];
  /** With plan: neither line wins or loses any material at all. */
  planQuiet?: boolean;
}

export interface ReasonInput {
  fenBefore: string;
  fenAfter: string;
  uci: string;
  /** The opponent's previous move. */
  prev?: { fenBefore: string; uci: string; san: string };
  /** Engine best line from before the move. */
  bestPv: readonly string[];
  /** Engine best line after the move (the reply first). */
  replyPv: readonly string[];
  /** Other searches of the better move and of the reply (same first move): a material claim must hold in all of them. */
  bestLines?: Lines;
  replyLines?: Lines;
  /** The best move is not the move played. */
  hasBetter: boolean;
  /** The threat check for this ply, if one ran. */
  probe?: { fen: string; eval: EngineEval };
}

const other = (c: CColor): CColor => (c === 'white' ? 'black' : 'white');
const W = (c: CColor): 'w' | 'b' => (c === 'white' ? 'w' : 'b');
const dist = (a: Square, b: Square) => Math.max(Math.abs(squareFile(a) - squareFile(b)), Math.abs(squareRank(a) - squareRank(b)));

function refAt(pos: Chess, sq: Square): PieceRef | undefined {
  const p = pos.board.get(sq);
  return p ? { role: p.role, square: makeSquare(sq), color: W(p.color) } : undefined;
}

function play(pos: Chess, uci: string): Chess | undefined {
  const m = legalMoveFromUci(pos, uci);
  if (!m) return undefined;
  const next = pos.clone();
  next.play(m);
  return next;
}

function lineKind(a: Square, b: Square): OpenedLine['line'] {
  if (squareFile(a) === squareFile(b)) return 'file';
  if (squareRank(a) === squareRank(b)) return 'rank';
  return 'diagonal';
}

/** Does the piece standing on `sq` at the start of `pv` get captured within `plies`? Follows it if it moves. */
export function pieceTakenInLine(fen: string, pv: readonly string[], sq: Square, plies = LINE_PLIES): boolean {
  const start = tryPositionFromFen(fen);
  const owner = start?.board.getColor(sq);
  if (!start || !owner) return false;
  let at = sq;
  let pos: Chess = start;
  for (const u of pv.slice(0, plies)) {
    const m = legalMoveFromUci(pos, u);
    if (!m) return false;
    if (pos.turn === owner && m.from === at) at = m.to;
    else if (pos.turn !== owner && m.to === at) return true;
    pos = pos.clone();
    pos.play(m);
  }
  return false;
}

export interface KeptCapture {
  piece: PieceRef;
  /** Ply of the line the capture is made on (0: the first move). */
  ply: number;
  /** What it nets: the piece, or the piece minus the one given back for it. */
  value: number;
  /** The capturing piece, when it is taken back ("wins the queen for the knight"). */
  forRole?: Role;
}

/**
 * Pieces (knight or more) that `side` captures in the line and keeps: not
 * taking back something just taken on that square, and not taken back on the
 * next move. "Wins the rook on f2" names one of these, never a trade.
 */
export function keptCaptures(fen: string, pv: readonly string[], plies: number, side: CColor): KeptCapture[] {
  const line = pvPositions(fen, pv, Math.min(pv.length, plies + 2));
  const out: KeptCapture[] = [];
  for (let j = 0; j < Math.min(plies, line.length - 1); j++) {
    const pos = line[j]!;
    if (pos.turn !== side) continue;
    const m = legalMoveFromUci(pos, pv[j]!);
    const to = pv[j]!.slice(2, 4);
    const taken = pos.board.get(parseSquare(to)!);
    if (!m || !taken || taken.color === side || PIECE_VALUE[taken.role] < 3) continue;
    const by = pos.board.getRole(m.from)!;
    const recapture = j > 0 && pv[j - 1]!.slice(2, 4) === to && isCaptureMove(line[j - 1]!, pv[j - 1]!);
    const takenBack = !!pv[j + 1] && !!line[j + 1] && pv[j + 1]!.slice(2, 4) === to && isCaptureMove(line[j + 1]!, pv[j + 1]!);
    const piece: PieceRef = { role: taken.role, square: to, color: W(taken.color) };
    if (recapture) continue;
    if (!takenBack) out.push({ piece, ply: j, value: PIECE_VALUE[taken.role] });
    // Taken back, but for much less: the queen for a knight.
    else if (by !== 'king' && PIECE_VALUE[taken.role] - PIECE_VALUE[by] >= 2) out.push({ piece, ply: j, value: PIECE_VALUE[taken.role] - PIECE_VALUE[by], forRole: by });
  }
  return out;
}

/** The SAN of `pv`, up to and including ply `upto` (at least one move, at most `max`). */
function sanUpTo(fen: string, pv: readonly string[], upto: number, max = 6): string[] {
  return pvToSan(fen, pv, Math.max(1, Math.min(upto, max)));
}

/**
 * The threat to name: the engine's top line, unless a capture or check does
 * about as well (within half a pawn, or the same mate). An in-between move
 * first ("d5, then take the queen") is the engine's precision, not the threat
 * a learner should see.
 */
export function directThreat(fen: string, ev: EngineEval): EngineEval['lines'][number] | undefined {
  const top = ev.lines[0];
  const pos = tryPositionFromFen(fen);
  if (!top || !pos) return top;
  const sign = pos.turn === 'white' ? 1 : -1;
  const score = (l: EngineEval['lines'][number]) => (l.mateWhite !== undefined ? sign * Math.sign(l.mateWhite) * (100000 - Math.abs(l.mateWhite)) : sign * (l.cpWhite ?? 0));
  const forcing = (l: EngineEval['lines'][number]) => {
    const u = l.pvUci[0];
    const next = u ? play(pos, u) : undefined;
    return !!u && (isCaptureMove(pos, u) || !!next?.isCheck());
  };
  if (forcing(top)) return top;
  return ev.lines.find((l) => l.pvUci[0] && forcing(l) && score(top) - score(l) <= (top.mateWhite !== undefined ? 0 : 50)) ?? top;
}

/**
 * The most valuable piece of the side to move that is attacked, can't be moved
 * anywhere without being lost, and is taken in every one of the lines. `lines`
 * start with the side to move's answer.
 */
function trappedPiece(pos: Chess, lines: Lines): PieceRef | undefined {
  const side = pos.turn;
  const enemy = other(side);
  const fen = fenOf(pos);
  let best: { piece: PieceRef; value: number } | undefined;
  for (const sq of pos.board[side].diff(pos.board.pawn).diff(pos.board.king)) {
    const value = PIECE_VALUE[pos.board.getRole(sq)!];
    if ((best && best.value >= value) || see(pos.board, sq, enemy) < 2) continue;
    const dests = pos.dests(sq);
    // Every square it can reach loses it too, even counting what it takes there.
    const escapes = [...dests].some((to) => {
      const next = pos.clone();
      const gain = pos.board.has(to) ? PIECE_VALUE[pos.board.getRole(to)!] : 0;
      next.play({ from: sq, to });
      return see(next.board, to, enemy) - gain < 2;
    });
    if (escapes || !lines.every((l) => l.length > 0 && pieceTakenInLine(fen, l, sq))) continue;
    best = { piece: refAt(pos, sq)!, value };
  }
  return best?.piece;
}

/**
 * What a side with a free move would do, when that is mate soon or at least
 * two points of material more than `already` (what it gets anyway).
 */
export function describeThreat(fen: string, line: EngineEval['lines'][number], side: CColor, already: number): Omit<ThreatFact, 'replySan'> | undefined {
  const mate = line.mateWhite === undefined ? undefined : side === 'white' ? line.mateWhite : -line.mateWhite;
  if (mate !== undefined) return mate > 0 && mate <= 5 ? { lineSan: pvToSan(fen, line.pvUci, mate * 2 - 1), mateIn: mate } : undefined;
  const gain = lineMaterial(fen, line.pvUci, LINE_PLIES);
  if (gain.net < 2 || gain.net - already < 2) return undefined;
  const motif = primaryMotif(tagMove(fen, line.pvUci[0]!, line.pvUci.slice(1)).filter((m) => (m.gain ?? 0) >= 2));
  const won = keptCaptures(fen, line.pvUci, LINE_PLIES, side).find((k) => k.ply === 0 && Math.abs(k.value - gain.net) <= 1);
  return { lineSan: sanUpTo(fen, line.pvUci, gain.plies), gain: gain.net, motif, wins: won?.piece, winsFor: won?.forRole };
}

/** One pawn is only worth naming when it falls within three moves and no enemy pawn is about to queen instead. */
function pawnWonSoon(fen: string, line: readonly string[], me: CColor): boolean {
  const ps = pvPositions(fen, line, line.length);
  const soon = [0, 2, 4].some((j) => ps[j + 1] && isCaptureMove(ps[j]!, line[j]!) && capturedRole(fenOf(ps[j]!), line[j]!) === 'pawn');
  if (!soon) return false;
  const end = ps[Math.min(ps.length - 1, LINE_PLIES)]!;
  const seventh = me === 'white' ? 1 : 6;
  return ![...end.board.pieces(other(me), 'pawn')].some((s) => squareRank(s) === seventh);
}

export function findReasons(i: ReasonInput): Reasons {
  const before = tryPositionFromFen(i.fenBefore);
  const after = tryPositionFromFen(i.fenAfter);
  const move = before && legalMoveFromUci(before, i.uci);
  if (!before || !after || !move) return {};
  const me = before.turn;
  const opp = other(me);
  const r: Reasons = {};
  const reply = i.replyPv[0];
  const playedLines: Lines = [i.replyPv, ...(i.replyLines ?? [])].map((l) => [i.uci, ...l]);
  const bestLines: Lines = [i.bestPv, ...(i.bestLines ?? [])];
  // What the move is sure to cost, and what the better one is sure to win.
  const played = { net: atMostGains(i.fenBefore, playedLines) };
  const best = i.hasBetter && i.bestPv.length ? { net: surelyGains(i.fenBefore, bestLines) } : played;
  r.lineNet = { best: best.net, played: played.net };
  const rel = best.net - played.net;
  const replySan = reply ? sanOfUci(i.fenAfter, reply) : undefined;

  // ---- Material the move loses ----
  // What the opponent wins back after the move, so a capture that is answered by losing something else counts.
  const tookRole = capturedRole(i.fenBefore, i.uci);
  const took = tookRole ? PIECE_VALUE[tookRole] : 0;
  const lostAfter = -(played.net - took);
  // What the move itself took counts: a knight for a knight loses nothing, whatever the reply takes.
  const lostOverall = -played.net;
  if (reply && replySan && rel >= 1 && lostAfter >= 1 && lostOverall >= 1) {
    const rt = parseSquare(reply.slice(2, 4))!;
    const victim = after.board.get(rt);
    const origin = move.to === rt ? move.from : rt;
    // A queen taken by a knight that is taken back costs the difference.
    const taker = after.board.getRole(parseSquare(reply.slice(0, 2))!)!;
    const takenBack = i.replyPv[1]?.slice(2, 4) === reply.slice(2, 4) && taker !== 'king';
    const forRole = victim && takenBack && PIECE_VALUE[victim.role] - PIECE_VALUE[taker] >= 2 ? taker : undefined;
    const cost = victim ? PIECE_VALUE[victim.role] - (forRole ? PIECE_VALUE[forRole] : 0) : 0;
    const ok =
      !!victim &&
      victim.color === me &&
      victim.role !== 'king' &&
      rel >= cost - 1 &&
      lostAfter >= cost - 1 &&
      see(after.board, rt, opp) >= 1 &&
      // Every search of the reply takes that piece's worth: for a piece, not only a pawn's.
      lostOverall >= Math.min(2, PIECE_VALUE[victim.role]) &&
      !(i.hasBetter && pieceTakenInLine(i.fenBefore, i.bestPv, origin));
    if (ok) {
      const piece = refAt(after, rt)!;
      const loosePrior = move.to !== rt && see(before.board, rt, opp) >= 1;
      if (loosePrior) {
        // Was it the opponent's last move that put it under attack?
        let bySan: string | undefined;
        let direct = false;
        if (i.prev) {
          const pb = tryPositionFromFen(i.prev.fenBefore);
          const same = pb?.board.get(rt);
          const createdByPrev = !!pb && !!same && same.role === victim!.role && same.color === me && see(pb.board, rt, opp) <= 0;
          if (createdByPrev) {
            bySan = i.prev.san;
            const prevTo = parseSquare(i.prev.uci.slice(2, 4))!;
            direct = attackersTo(before.board, rt, opp).has(prevTo);
          }
        }
        r.ignoredThreat = { piece, bySan, direct, replySan, ...(forRole ? { forRole } : {}) };
      } else {
        const defended = attackersTo(before.board, rt, me).has(move.from) && !attackersTo(after.board, rt, me).has(move.to);
        r.loose = { piece, cause: move.to === rt ? 'moved' : defended ? 'defender' : 'other', replySan, ...(forRole ? { forRole } : {}) };
      }
    }
    if (!r.loose && !r.ignoredThreat) {
      // Quote the reply line up to where the material is won, and only claim what that quote shows.
      const line = pvPositions(i.fenAfter, i.replyPv, Math.min(MAX_QUOTE, i.replyPv.length));
      const start = materialFor(after, opp);
      for (let j = 1; j < line.length; j++) {
        if (!isCaptureMove(line[j - 1]!, i.replyPv[j - 1]!)) continue;
        const net = materialFor(line[j]!, opp) - start - took;
        const next = i.replyPv[j];
        const settled = !next || !isCaptureMove(line[j]!, next);
        if (settled && net >= 1 && net >= Math.min(lostOverall, rel)) {
          r.lineLoss = { net, lineSan: pvToSan(i.fenAfter, i.replyPv, j) };
          break;
        }
      }
    }
  }

  // ---- A piece with nowhere to go ----
  const reachedBy = (from: Chess, uci: string | undefined) => (uci ? play(from, uci) : undefined);
  if (reply && replySan && lostOverall >= 2 && rel >= 2) {
    const then = reachedBy(after, reply);
    const piece = then && !then.isCheck() ? trappedPiece(then, playedLines.map((l) => l.slice(2))) : undefined;
    // Trapped by this move, not before it.
    if (piece && see(before.board, parseSquare(piece.square)!, opp) < 2) r.trapped = { piece, bySan: replySan, missed: false };
  }
  if (!r.trapped && i.hasBetter && i.bestPv[0] && best.net >= 2 && rel >= 2) {
    const then = reachedBy(before, i.bestPv[0]);
    const piece = then && !then.isCheck() ? trappedPiece(then, bestLines.map((l) => l.slice(1))) : undefined;
    if (piece) r.trapped = { piece, bySan: sanOfUci(i.fenBefore, i.bestPv[0]) ?? '', missed: true };
  }

  // ---- The reply uses a line the move opened ----
  if (reply) {
    const afterReply = play(after, reply);
    const king = afterReply?.board.kingOf(me);
    if (afterReply && king !== undefined) {
      const rt = parseSquare(reply.slice(2, 4))!;
      const movedRef: PieceRef = { role: before.board.getRole(move.from)!, square: makeSquare(move.from), color: W(me) };
      const opened = (from: Square) => between(from, king).has(move.from) && !between(from, king).has(move.to);
      const replier = afterReply.board.get(rt);
      if (replier && (replier.role === 'bishop' || replier.role === 'rook' || replier.role === 'queen') && opened(rt)) {
        const blockers = between(rt, king).intersect(afterReply.board.occupied);
        const only = blockers.singleSquare();
        const pinned = only !== undefined && afterReply.board.getColor(only) === me ? afterReply.board.get(only) : undefined;
        if (only !== undefined && pinned && PIECE_VALUE[pinned.role] >= PIECE_VALUE[replier.role] + 2 && attacks(replier, rt, afterReply.board.occupied).has(only)) {
          r.opensLine = { line: lineKind(rt, king), moved: movedRef, replySan: replySan!, pinned: refAt(afterReply, only), check: false };
        }
      }
      if (!r.opensLine && afterReply.isCheck()) {
        for (const c of afterReply.kingAttackers(king, opp, afterReply.board.occupied)) {
          const role = afterReply.board.getRole(c);
          if ((role === 'bishop' || role === 'rook' || role === 'queen') && opened(c)) {
            r.opensLine = { line: lineKind(c, king), moved: movedRef, replySan: replySan!, check: true };
            break;
          }
        }
      }
    }
  }

  // ---- What the opponent threatens after the reply (threat check) ----
  const pl = i.probe && directThreat(i.probe.fen, i.probe.eval);
  if (i.probe && pl?.pvUci[0] && replySan) {
    const threat = describeThreat(i.probe.fen, pl, opp, 0);
    // Only a threat the best defence doesn't fully meet explains the move. One that is simply answered doesn't.
    if (threat && (threat.mateIn || lostOverall >= 2)) r.threat = { replySan, ...threat };
  }

  // ---- A pawn push in front of the castled king ----
  if (before.board.getRole(move.from) === 'pawn' && i.replyPv.length) {
    const k = after.board.kingOf(me);
    const back = me === 'white' ? 0 : 7;
    if (k !== undefined && squareRank(k) === back && (squareFile(k) >= 5 || squareFile(k) <= 2) && Math.abs(squareFile(move.from) - squareFile(k)) <= 1) {
      const line = pvPositions(i.fenAfter, i.replyPv, 3);
      for (const j of [0, 2]) {
        const pos = line[j];
        const u = i.replyPv[j];
        if (!pos || !u || !line[j + 1]) break;
        const kingSq = pos.board.kingOf(me)!;
        const to = parseSquare(u.slice(2, 4))!;
        const check = line[j + 1]!.isCheck();
        if (dist(to, kingSq) <= 1 || check) {
          r.kingCover = { pawnFile: 'abcdefgh'[squareFile(move.from)]!, landingSan: sanOfUci(fenOf(pos), u) ?? '', check };
          break;
        }
      }
      if (r.kingCover && !r.kingCover.landingSan) delete r.kingCover;
    }
  }

  // ---- What the best move wins ----
  if (i.hasBetter && i.bestPv[0] && rel >= 1 && best.net >= 1 && (best.net >= 2 || bestLines.every((l) => pawnWonSoon(i.fenBefore, l, me)))) {
    const mw: MissedWin = { net: best.net };
    const kept = keptCaptures(i.fenBefore, i.bestPv, LINE_PLIES, me);
    const everywhere = (k: KeptCapture) => bestLines.every((l) => keptCaptures(i.fenBefore, l, LINE_PLIES, me).some((x) => x.piece.role === k.piece.role));
    const named = kept.find((k) => Math.abs(k.value - best.net) <= 1 && everywhere(k));
    if (named) {
      mw.wins = named.piece;
      if (named.forRole) mw.winsFor = named.forRole;
      if (named.ply > 0) mw.winsLater = true;
    }
    const line = pvPositions(i.fenBefore, i.bestPv, 1);
    const afterBest = line[1];
    const b = legalMoveFromUci(before, i.bestPv[0]);
    if (afterBest && b) {
      const attacker = afterBest.board.get(b.to);
      // The best move attacks a piece that its line then takes and keeps.
      const target = attacker && kept.find((k) => k.ply > 0 && parseSquare(k.piece.square) !== b.to && attacks(attacker, b.to, afterBest.board.occupied).has(parseSquare(k.piece.square)!));
      if (target) {
        const t = parseSquare(target.piece.square)!;
        if (afterBest.board.get(t)?.role === target.piece.role && afterBest.board.getColor(t) === opp) {
          mw.attacks = { piece: target.piece, undefended: attackersTo(afterBest.board, t, opp).isEmpty() };
        }
      }
    }
    r.missedWin = mw;
  }

  // ---- What the better move does about it ----
  if (i.hasBetter && i.bestPv[0]) {
    const b = legalMoveFromUci(before, i.bestPv[0]);
    const afterBest = b && play(before, i.bestPv[0]);
    // The piece the reply takes, unless the move itself put it there.
    const rt = reply ? parseSquare(reply.slice(2, 4))! : undefined;
    const taken = rt !== undefined && rt !== move.to ? after.board.get(rt) : undefined;
    const victim = r.ignoredThreat?.piece ?? (r.loose && r.loose.cause !== 'moved' ? r.loose.piece : taken && taken.color === me && taken.role !== 'king' ? refAt(after, rt!) : undefined);
    if (b && afterBest) {
      if (victim) {
        const s = parseSquare(victim.square)!;
        if (b.from === s && see(afterBest.board, b.to, opp) <= 0 && !pieceTakenInLine(i.fenBefore, i.bestPv, s)) r.betterDoes = { kind: 'moves', piece: victim };
        else if (afterBest.board.get(s)?.role === victim.role && attackersTo(afterBest.board, s, me).has(b.to) && see(afterBest.board, s, opp) <= 0) {
          r.betterDoes = { kind: 'protects', piece: victim };
        }
      }
      const usesReply = r.loose || r.ignoredThreat || r.lineLoss || r.threat || r.opensLine;
      // "Covers f5": the reply could still be played after the better move, and would now meet that piece.
      const stillSame = reply && legalMoveFromUci(afterBest, reply) && isCaptureMove(afterBest, reply) === isCaptureMove(after, reply);
      if (!r.betterDoes && reply && rt !== undefined && usesReply && i.bestPv[1] !== reply && stillSame) {
        const piece = afterBest.board.get(b.to);
        if (piece && b.to !== rt && attacks(piece, b.to, afterBest.board.occupied).has(rt)) r.betterDoes = { kind: 'covers', square: makeSquare(rt) };
      }
    }
  }

  // ---- Level material either way: the engine's plan ----
  const [bestMax, playedMin] = [atMostGains(i.fenBefore, bestLines), surelyGains(i.fenBefore, playedLines)];
  if (i.hasBetter && Math.abs(rel) < 1 && i.bestPv.length >= 3) {
    const san = pvToSan(i.fenBefore, i.bestPv, 5);
    const plan = san.filter((_, j) => j % 2 === 0);
    if (plan.length >= 2) {
      r.plan = plan;
      if ([best.net, played.net, bestMax, playedMin].every((n) => n === 0)) r.planQuiet = true;
    }
  }
  return r;
}
