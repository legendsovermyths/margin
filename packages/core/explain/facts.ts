import type { BoardEnd, Color, DrawnBy, EngineEval, MoveClass, TablebaseCategory } from '../types';
import type { Role } from 'chessops/types';
import type { Classification } from '../classify/classify';
import type { LevelGroup, Peers } from '../level/level';
import type { Idea } from '../ideas/ideas';
import { pvToSan, tryPositionFromFen } from '../chess/position';
import { capturedRole, settledMaterial } from '../chess/line';
import { PIECE_VALUE } from '../chess/material';
import { formatEval } from '../maths/winprob';
import type { Phase } from '../phase/divider';
import { MOTIF_LABEL, type Motif, type MotifKind, type PieceRef } from '../tactics/motifs';
import { makeSquare, parseSquare } from 'chessops/util';
import { atMostGains, motifsThatHold, surelyGains, type Lines } from './agree';
import { outlook, type Outlook } from './outlook';
import { contrasts, type Contrast, type Contrasts, type GainKind } from './contrast';
import { findReasons, type Reasons } from './reasons';

/** Every claim an explanation may make. Built only from engine output and board computation. */
export interface ExplainFacts extends Reasons {
  ply: number;
  moveNumber: number;
  side: 'White' | 'Black';
  moveSan: string;
  cls: MoveClass;
  /** Engine evaluations as display strings, White's point of view. */
  evalBefore: string;
  evalAfter: string;
  /** Win-percentage points lost by the move (mover's view), rounded. */
  lossPct: number;
  bestSan?: string;
  bestEval?: string;
  /** Best line from the position before the move (SAN, ≤ 6 plies). */
  bestLineSan: string[];
  /** Engine's best continuation after the move played (SAN, ≤ 6 plies). */
  replyLineSan: string[];
  /** Great: how many win-percentage points the second-best move loses. */
  onlyMoveGap?: number;
  motifsPlayed: Motif[];
  motifsMissed: Motif[];
  /** Tactics the opponent's best reply carries out (what the move allowed). */
  threats: Motif[];
  /** Material (points) the opponent's best line wins once captures settle. */
  materialLost?: number;
  /** The mover's piece the opponent's best reply captures first, when that line wins material. */
  loses?: PieceRef;
  /** The material lost after this move would also have been lost after the best move. */
  lostEitherWay?: boolean;
  /** Mate the move allows (opponent mates in N). */
  allowsMateIn?: number;
  /** Getting mated anyway, the move brings the mate clearly closer: in `to` moves, not `from`. */
  hastensMate?: { from: number; to: number };
  /** The better move isn't mated and isn't close to it. In a hopeless position it may only put the mate off. */
  avoidsMate?: true;
  /** Mate the mover had before the move but no longer has. */
  missedMateIn?: number;
  /** The mover had mate in N but the move only keeps a slower mate. */
  fasterMateIn?: number;
  /** With fasterMateIn: the played move's mate, counted from the same position (mate after it + 1). */
  playedMateIn?: number;
  /** The piece the move itself captured. */
  took?: Role;
  /** Mate the move itself creates (mover mates in N), or 0 for checkmate on the board. */
  matesIn?: number;
  sacrifice?: PieceRef;
  /** The move ends the game in a draw. */
  draws?: Exclude<BoardEnd, 'checkmate'> | DrawnBy;
  miss?: { opponentSan: string; opportunityPct: number };
  /** Two separate searches disagreed about whether this was an error, so it isn't called one. */
  closeCall?: true;
  /** The mate this move allows was coming whatever was played. */
  matedAnyway?: true;
  /** What players of the same level do here (core/level), and what the move means for this player. */
  peers?: Peers;
  group?: LevelGroup;
  /** The grade it would have had without taking the level into account. */
  was?: MoveClass;
  tablebase?: { before: TablebaseCategory; after: TablebaseCategory };
  phase: Phase;
  openingName?: string;
  /** Everyday ideas of the move, from the board (development, castling…). */
  ideas?: Idea[];
  /** Everyday ideas of the better move, for errors. */
  bestIdeas?: Idea[];
  /** What changes further on because of the move, when nothing is won or lost soon. */
  outlook?: Outlook;
  /** What separates the move from the better one: what it lets happen, and what the better move does (contrast.ts). */
  contrast?: Contrasts;
  /** For a good move: what it does that the next best one doesn't. */
  sets?: Contrast<GainKind>[];
  /** Where the game stands for the mover after a good move. */
  standing?: 'winning' | 'better' | 'level' | 'worse' | 'lost';
  /** The better move is on show next to this one, so the text needn't point to it. */
  bestShown?: boolean;
}

export interface FactInput {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  before: EngineEval;
  after: EngineEval;
  classification: Classification;
  motifsPlayed: Motif[];
  motifsMissed: Motif[];
  threats: Motif[];
  phase: Phase;
  openingName?: string;
  prevSan?: string;
  /** Tablebase categories from the mover's point of view. */
  tablebase?: { before: TablebaseCategory; after: TablebaseCategory };
  ideas?: Idea[];
  bestIdeas?: Idea[];
  /** The opponent's previous move. */
  prev?: { fenBefore: string; uci: string; san: string };
  /** Other searches of the better move (from before) and of the reply (from after). */
  bestLines?: Lines;
  replyLines?: Lines;
  /** The threat check after the engine's reply, when one ran (threatcheck pass). */
  probe?: { fen: string; eval: EngineEval };
}

const ERRORS = new Set<MoveClass>(['inaccuracy', 'mistake', 'blunder', 'miss']);

const LINE_PLIES = 6;
/** Centipawns, for the side to move. */
const HOPELESS = -600;

function moverMate(ev: EngineEval, color: Color): number | undefined {
  const m = ev.lines[0]?.mateWhite;
  if (m === undefined) return undefined;
  return color === 'w' ? m : -m;
}

/** Keep only the tactics that hold in every search. */
function checked(i: FactInput): FactInput {
  const me = i.color === 'w' ? 'white' : 'black';
  const after = [i.after.lines[0]?.pvUci ?? [], ...(i.replyLines ?? [])];
  return {
    ...i,
    motifsPlayed: motifsThatHold(i.motifsPlayed, i.fenBefore, me, after.map((l) => [i.uci, ...l]), i.prev?.uci),
    motifsMissed: motifsThatHold(i.motifsMissed, i.fenBefore, me, [i.before.lines[0]?.pvUci ?? [], ...(i.bestLines ?? [])], i.prev?.uci),
    threats: motifsThatHold(i.threats, i.fenAfter, me === 'white' ? 'black' : 'white', after, i.uci),
  };
}

export function buildFacts(input: FactInput): ExplainFacts {
  const i = checked(input);
  const best = i.before.lines[0];
  const replyPv = i.after.lines[0]?.pvUci ?? [];
  const c = i.classification;
  const facts: ExplainFacts = {
    ply: i.ply,
    moveNumber: i.moveNumber,
    side: i.color === 'w' ? 'White' : 'Black',
    moveSan: i.san,
    cls: c.cls,
    evalBefore: formatEval(best),
    evalAfter: formatEval(i.after.lines[0]),
    lossPct: Math.round(c.loss * 100),
    bestLineSan: best ? pvToSan(i.fenBefore, best.pvUci, LINE_PLIES) : [],
    replyLineSan: pvToSan(i.fenAfter, replyPv, LINE_PLIES),
    motifsPlayed: i.motifsPlayed,
    motifsMissed: i.motifsMissed,
    threats: i.threats,
    phase: i.phase,
    openingName: i.openingName,
  };
  if (best && !c.isTopMove) {
    facts.bestSan = facts.bestLineSan[0];
    facts.bestEval = formatEval(best);
  }
  if (c.cls === 'great' && c.secondWin !== undefined) facts.onlyMoveGap = Math.floor(c.bestWin - c.secondWin);

  const after = tryPositionFromFen(i.fenAfter);
  if (after?.isCheckmate()) facts.matesIn = 0;
  if (i.after.terminal && i.after.terminal !== 'checkmate') facts.draws = i.after.terminal;
  const mBefore = moverMate(i.before, i.color);
  const mAfter = moverMate(i.after, i.color);
  if (mAfter !== undefined && mAfter > 0) facts.matesIn = mAfter;
  if (mAfter !== undefined && mAfter < 0 && !(mBefore !== undefined && mBefore < 0)) facts.allowsMateIn = -mAfter;
  if (c.hastensMate && facts.bestSan) {
    facts.hastensMate = c.hastensMate;
    delete facts.allowsMateIn;
  } else if (c.matedAnyway && mAfter !== undefined && mAfter < 0) facts.allowsMateIn = -mAfter;
  if (facts.allowsMateIn !== undefined && best && (best.cpWhite ?? 0) * (i.color === 'w' ? 1 : -1) > HOPELESS) facts.avoidsMate = true;
  if (mBefore !== undefined && mBefore > 0 && !(mAfter !== undefined && mAfter > 0) && !after?.isCheckmate()) facts.missedMateIn = mBefore;
  // Mate counts are the mating side's moves: the fastest continuation leaves mate in N−1.
  if (mBefore !== undefined && mBefore > 0 && mAfter !== undefined && mAfter > 0 && mAfter > mBefore - 1) {
    facts.fasterMateIn = mBefore;
    facts.playedMateIn = mAfter + 1;
  }
  const took = capturedRole(i.fenBefore, i.uci);
  if (took) facts.took = took;

  // Material the opponent's best reply wins, verified by playing the engine line out.
  if (after && replyPv.length && facts.allowsMateIn === undefined && !facts.hastensMate) {
    const surely = surelyGains(i.fenAfter, [replyPv, ...(i.replyLines ?? [])]);
    const settled = { net: Math.min(surely, settledMaterial(i.fenAfter, replyPv, 10).net) };
    // Count from before the move too, so a capture that is simply recaptured
    // (a trade) is not described as losing the piece.
    const overall = { net: atMostGains(i.fenBefore, [replyPv, ...(i.replyLines ?? [])].map((l) => [i.uci, ...l])) };
    if (settled.net >= 2 && overall.net <= -2) {
      facts.materialLost = settled.net;
      const toSq = replyPv[0]!.slice(2, 4);
      const target = after.board.get(parseSquare(toSq)!);
      if (target && target.color !== after.turn && target.role !== 'king' && Math.abs(settled.net - PIECE_VALUE[target.role]) <= 1) {
        facts.loses = { role: target.role, square: toSq, color: i.color };
      }
      // The best line gives up about as much: the loss is not this move's doing.
      const m = c.material;
      if (m && m.best <= -2 && m.gap < 2) facts.lostEitherWay = true;
    }
  }

  if (c.sacrifice?.isSacrifice && c.sacrifice.piece) {
    facts.sacrifice = { role: c.sacrifice.piece.role, square: makeSquare(c.sacrifice.piece.square), color: i.color };
  }
  if (c.cls === 'miss' && c.miss && i.prevSan) facts.miss = { opponentSan: i.prevSan, opportunityPct: Math.round(c.miss.opportunity) };
  if (c.peers) facts.peers = c.peers;
  if (c.group) facts.group = c.group;
  if (c.was) facts.was = c.was;
  if (c.matedAnyway) facts.matedAnyway = true;
  if (c.closeCall && facts.bestSan) facts.closeCall = true;
  if (i.tablebase) facts.tablebase = i.tablebase;
  if (i.ideas?.length) facts.ideas = i.ideas;
  // Something better was there: an error, or a finer point.
  const lesson = ERRORS.has(c.cls) || c.group === 'finer' || c.group === 'habit';
  if (i.bestIdeas?.length && facts.bestSan) facts.bestIdeas = i.bestIdeas;
  const playedLines = [replyPv, ...(i.replyLines ?? [])].map((l) => [i.uci, ...l]);
  if (lesson && !c.isTopMove && best && replyPv.length) {
    const found = contrasts({ fenBefore: i.fenBefore, phase: i.phase, played: playedLines, best: [best.pvUci, ...(i.bestLines ?? [])] });
    if (found.harms.length || found.gains.length) facts.contrast = found;
  }
  if (!ERRORS.has(c.cls) && c.cls !== 'book' && c.cls !== 'forced') {
    facts.standing = c.afterWin >= 90 ? 'winning' : c.afterWin >= 62 ? 'better' : c.afterWin > 38 ? 'level' : c.afterWin > 10 ? 'worse' : 'lost';
    const next = i.before.lines.find((l) => l.pvUci[0] && l.pvUci[0] !== i.uci);
    if (!lesson && next && replyPv.length && !c.closeCall) {
      // Castling some moves on is too often played differently to be this move's point.
      const gains = contrasts({ fenBefore: i.fenBefore, phase: i.phase, played: [next.pvUci], best: playedLines }).gains.filter((g) => g.kind !== 'castles-soon');
      if (gains.length) facts.sets = gains;
    }
  }
  if (lesson && facts.allowsMateIn === undefined && !facts.hastensMate && facts.missedMateIn === undefined) {
    const reasons = findReasons({
      fenBefore: i.fenBefore,
      fenAfter: i.fenAfter,
      uci: i.uci,
      prev: i.prev,
      bestPv: best?.pvUci ?? [],
      replyPv,
      bestLines: i.bestLines,
      replyLines: i.replyLines,
      hasBetter: !c.isTopMove,
      probe: i.probe,
    });
    // A piece the reply wins only explains the move if the better one would have kept it.
    const net = reasons.lineNet;
    if (net && facts.bestSan && net.best - net.played < 1) facts.threats = facts.threats.filter((m) => m.gain === undefined);
    delete reasons.lineNet;
    Object.assign(facts, reasons);
    if (!c.isTopMove && best && replyPv.length) {
      const found = outlook(i.fenBefore, i.color === 'w' ? 'white' : 'black', [replyPv, ...(i.replyLines ?? [])].map((l) => [i.uci, ...l]), [best.pvUci, ...(i.bestLines ?? [])]);
      if (found) facts.outlook = found;
    }
  }
  return facts;
}

export const CLASS_WORD: Record<MoveClass, string> = {
  brilliant: 'Brilliant',
  great: 'Great',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  book: 'Book',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  miss: 'Miss',
  blunder: 'Blunder',
  forced: 'Forced',
};

export function motifLabel(k: MotifKind): string {
  return MOTIF_LABEL[k];
}
