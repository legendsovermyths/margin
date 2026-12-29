import { parseFen } from 'chessops/fen';
import { isError } from '../classify/classify';
import { materialOf, PIECE_VALUE, ROLES_BY_VALUE, type MaterialSide } from '../chess/material';
import type { ExplainFacts } from '../explain/facts';
import type { GuideInput } from '../guide/guide';
import type { Phase } from '../phase/divider';
import type { Color, MoveClass, Ply } from '../types';

/**
 * A game as chapters. The winning chances over the game are cut where they
 * turn, and each part is told with what brought it about: one move or several,
 * the piece it cost, the clock. Everything comes from the stored review, so an
 * old review gets its story without being searched again. `tell.ts` words it.
 */
export type PieceName = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen';

export type Cause =
  | { kind: 'missed-mate' }
  | { kind: 'allowed-mate' }
  /** Captured in the game for nothing. */
  | { kind: 'lost'; piece: PieceName }
  /** Left to be taken, whether or not it was. */
  | { kind: 'left'; piece: PieceName }
  /** A piece that could have been won. */
  | { kind: 'missed'; piece: PieceName };

export interface Chapter {
  id: string;
  /**
   * `quiet`: how things stood while nothing much changed. `rise` and `fall`
   * are the teller's own chances. `wild`: big mistakes on both sides in turn.
   */
  kind: 'quiet' | 'rise' | 'fall' | 'wild';
  /** Positions it runs between (0 is the start of the game). */
  from: number;
  to: number;
  /** The teller's winning chances at both ends, rounded; the average for a quiet one. */
  start: number;
  end: number;
  phase: Phase;
  /** The one move that did it. Without it, several moves did, none of them big enough alone. */
  ply?: number;
  cause?: Cause;
  /** Moves of the side that lost ground, and how many of them the review calls mistakes. */
  moves: number;
  mistakes?: number;
  /** None of them was a mistake or cost much by itself. */
  gradual?: true;
  /** A pawn of the side that gained reached the last rank as it ended. */
  promoted?: true;
  /** Material the teller came out ahead or behind by, when only one side lost anything. */
  won?: Pieces;
  lost?: Pieces;
  /** The turn was undone almost at once: this chapter answers the one before. */
  straightBack?: true;
}

export type Pieces = Partial<Record<PieceName, number>>;

/** What the story calls a mistake, as the table of moves next to it does. An inaccuracy is a smaller slip. */
const MISTAKE = new Set<MoveClass>(['mistake', 'blunder', 'miss']);

export type GameEnd = 'checkmate' | 'resignation' | 'time' | 'abandoned' | 'stalemate' | 'repetition' | 'agreement' | 'draw' | 'other';

export interface Good {
  kind: 'climb' | 'hard-move' | 'run' | 'clean-finish';
  phase: Phase;
  /** Position to open. */
  at: number;
  start?: number;
  end?: number;
  /** Good moves in a row, and the phase they began in when it was another. */
  moves?: number;
  since?: Phase;
}

export interface Clock {
  kind: 'short' | 'fast';
  /** It was not in the costliest part, but in the one that lost the game. */
  late?: true;
  /** short: the teller's clock as the costly part began and ended, and the opponent's as it ended. */
  startMs?: number;
  endMs?: number;
  theirsMs?: number;
  /** fast: how long the costly move took, and what was left. */
  spentMs?: number;
  leftMs?: number;
}

export interface Story {
  /** Whose side it is told from: the player's own, else the winner's, else White's. */
  side: Color;
  mine: boolean;
  result: 'win' | 'loss' | 'draw';
  end: GameEnd;
  /** The teller's chances in the final position, and the best and worst before it. */
  final: number;
  high: number;
  low: number;
  /** Clear leads that passed from one side to the other. */
  leadChanges: number;
  chapters: Chapter[];
  /** The part that cost the teller most, as an index into `chapters`. */
  costly?: number;
  good?: Good;
  clock?: Clock;
  /** From the last turn on, at least five more moves each way, the winner stayed ahead. */
  held?: true;
  /** The other side's very last move was a big mistake, and nobody made use of it. */
  lastGift?: true;
}

export type StoryInput = Omit<GuideInput, 'plies' | 'game'> & {
  game: GuideInput['game'] & { initialFen?: string; timeControl?: { baseSec: number; dailySec?: number } };
  plies: readonly Pick<Ply, 'san' | 'color' | 'moveNumber' | 'fenAfter' | 'clockMs' | 'timeSpentMs'>[];
};

/** A turn is at least this many points of winning chances; the bar rises until a game has few enough of them. */
const TURN = 20;
const MAX_TURNS = 4;
/** The share of a turn at each end that is left off, so a chapter begins where the change does. */
const EDGE = 0.15;
/** One move did it when it made up this much of the change, and cost at least this many points. */
const ALONE = 0.6;
const BIG = 15;
/** Plies after a turn in which a pawn may still reach the last rank because of it. */
const PROMOTES = 6;
const CLEARLY = 72;
/** How long nothing may happen before it is worth a chapter. */
const QUIET_PLIES = 8;
/** Plies within which a turn counts as undone at once. */
const STRAIGHT_BACK = 4;

export const LEVEL = { low: 42, high: 58 } as const;

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

function endOf(g: StoryInput): GameEnd {
  const t = g.game.termination ?? '';
  if (g.game.result === '1/2-1/2') return /stalemate/i.test(t) ? 'stalemate' : /repetition/i.test(t) ? 'repetition' : /agree/i.test(t) ? 'agreement' : 'draw';
  if (g.plies.at(-1)?.san.endsWith('#')) return 'checkmate';
  return /resign/i.test(t) ? 'resignation' : /abandon/i.test(t) ? 'abandoned' : /time/i.test(t) ? 'time' : 'other';
}

/** Where the line turns: the start, every high and low that is `turn` or more away from the next, and the end. */
function pivots(y: readonly number[], turn: number): number[] {
  const out = [0];
  let hi = 0;
  let lo = 0;
  let dir = 0;
  for (let i = 1; i < y.length; i++) {
    if (y[i]! >= y[hi]!) hi = i;
    if (y[i]! <= y[lo]!) lo = i;
    if (dir >= 0 && y[hi]! - y[i]! >= turn) {
      if (hi > out.at(-1)!) out.push(hi);
      dir = -1;
      lo = i;
      hi = i;
    } else if (dir <= 0 && y[i]! - y[lo]! >= turn) {
      if (lo > out.at(-1)!) out.push(lo);
      dir = 1;
      hi = i;
      lo = i;
    }
  }
  const last = dir > 0 ? hi : dir < 0 ? lo : 0;
  if (last > out.at(-1)!) out.push(last);
  return out;
}

/** The part of a turn in which it happened. */
function trim(y: readonly number[], a: number, b: number): [number, number] {
  const d = y[b]! - y[a]!;
  const s = Math.sign(d);
  const edge = Math.abs(d) * EDGE;
  let from = a;
  for (let i = a; i < b; i++) if ((y[i]! - y[a]!) * s <= edge) from = i;
  let to = b;
  for (let i = b; i > from; i--) if ((y[b]! - y[i]!) * s <= edge) to = i;
  return [from, to];
}

const pieceName = (r: string | undefined): PieceName | undefined => (r && r !== 'king' ? (r as PieceName) : undefined);

/** Why the mover's chances fell on this move, when it can be said without the move. */
function causeOf(f: ExplainFacts | undefined, next: string | undefined): Cause | undefined {
  if (!f) return undefined;
  if (f.missedMateIn !== undefined) return { kind: 'missed-mate' };
  if (f.allowsMateIn !== undefined && !f.matedAnyway) return { kind: 'allowed-mate' };
  if (f.lostEitherWay || f.closeCall) return undefined;
  const missed = f.missedWin?.wins && !f.missedWin.winsFor ? f.missedWin : undefined;
  const p = f.loses;
  const role = pieceName(p?.role);
  if (p && role && role !== 'pawn' && !f.took && (f.materialLost ?? 0) >= PIECE_VALUE[p.role] && next?.includes(`x${p.square}`)) return { kind: 'lost', piece: role };
  if (missed && missed.net >= 3) {
    const piece = pieceName(missed.wins!.role);
    if (piece && piece !== 'pawn') return { kind: 'missed', piece };
  }
  const left = f.ignoredThreat && !f.ignoredThreat.forRole ? f.ignoredThreat.piece : f.loose && !f.loose.forRole ? f.loose.piece : undefined;
  const leftRole = pieceName(left?.role);
  if (left && leftRole && leftRole !== 'pawn' && !f.took) return { kind: 'left', piece: leftRole };
  return undefined;
}

type Count = Record<PieceName, number>;
const count = (m: MaterialSide): Count => ({ pawn: m.pawn, knight: m.knight, bishop: m.bishop, rook: m.rook, queen: m.queen });

function boardAt(g: StoryInput, i: number) {
  const fen = i === 0 ? g.game.initialFen : g.plies[i - 1]!.fenAfter;
  const setup = fen ? parseFen(fen) : undefined;
  if (!setup?.isOk) return undefined;
  const m = materialOf(setup.value.board);
  return { w: count(m.white), b: count(m.black), balance: m.balance };
}

/** What each side lost between two positions, with like traded for like left out; undefined while a piece is still to be taken back. */
function net(g: StoryInput, from: number, to: number, side: Color): { won?: Pieces; lost?: Pieces } {
  const a = boardAt(g, from);
  const settled = [to, Math.min(to + 1, g.plies.length), Math.min(to + 2, g.plies.length)].map((i) => boardAt(g, i));
  const b = settled[0];
  if (!a || !b || settled.some((s) => !s || Math.abs(s.balance - b.balance) >= 1)) return {};
  const gone = (c: Color) => Object.fromEntries(ROLES_BY_VALUE.map((r) => [r, Math.max(0, a[c][r as PieceName] - b[c][r as PieceName])])) as Count;
  const mine = gone(side);
  const theirs = gone(other(side));
  for (const r of Object.keys(mine) as PieceName[]) {
    const even = Math.min(mine[r], theirs[r]);
    mine[r] -= even;
    theirs[r] -= even;
  }
  // A bishop for a knight is a trade.
  for (const [x, z] of [['bishop', 'knight'], ['knight', 'bishop']] as const) {
    const even = Math.min(mine[x], theirs[z]);
    mine[x] -= even;
    theirs[z] -= even;
  }
  const pieces = (c: Count): Pieces | undefined => {
    const some = Object.entries(c).filter(([, n]) => n > 0);
    return some.length && some.length <= 2 ? (Object.fromEntries(some) as Pieces) : undefined;
  };
  const any = (c: Count) => Object.values(c).some((n) => n > 0);
  if (any(mine) && any(theirs)) return {};
  const [won, lost] = [pieces(theirs), pieces(mine)];
  return { ...(won ? { won } : {}), ...(lost ? { lost } : {}) };
}

/** Three or more turns that each undid the last are one chapter: nobody follows them one by one. */
function merge(chapters: Chapter[]): void {
  for (let i = 0; i < chapters.length; i++) {
    let j = i;
    while (chapters[j + 1]?.straightBack) j++;
    if (j - i < 2 || chapters[i]!.kind === 'quiet') continue;
    const [a, b] = [chapters[i]!, chapters[j]!];
    chapters.splice(i, j - i + 1, { id: '', kind: 'wild', from: a.from, to: b.to, start: a.start, end: b.end, phase: a.phase, moves: j - i + 1 });
  }
}

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Tells a reviewed game as chapters; undefined for an unfinished game or an incomplete review. */
export function storyOf(g: StoryInput): Story | undefined {
  const { result, myColor } = g.game;
  const n = g.plies.length;
  if (result === '*' || n < 2 || g.winsWhite.length <= n || g.winsWhite.some((x) => x === undefined) || g.moves.length < n || g.facts.length < n) return undefined;
  const winner: Color | undefined = result === '1-0' ? 'w' : result === '0-1' ? 'b' : undefined;
  const side: Color = myColor ?? winner ?? 'w';
  const y = g.winsWhite.slice(0, n + 1).map((w) => (side === 'w' ? w : 100 - w));
  const phaseAt = (ply: number): Phase => g.facts[Math.max(0, Math.min(n - 1, ply))]!.phase;
  /** What a move cost the side that played it. */
  const cost = (ply: number) => Math.max(0, g.plies[ply]!.color === side ? y[ply]! - y[ply + 1]! : y[ply + 1]! - y[ply]!);

  let turn = TURN;
  let at = pivots(y, turn);
  while (at.length - 1 > MAX_TURNS && turn < 60) at = pivots(y, (turn += 5));

  const chapters: Chapter[] = [];
  const quiet = (from: number, to: number) => {
    const avg = Math.round(mean(y.slice(from, to + 1)));
    // Not in the middle of an exchange.
    const material = [0, 1, 2, 3].map((k) => (to - k > from ? net(g, 0, to - k, side) : {})).find((m) => m.won || m.lost);
    chapters.push({ id: '', kind: 'quiet', from, to, start: avg, end: avg, phase: phaseAt(from), moves: 0, ...material });
  };
  let last = 0;
  for (let k = 1; k < at.length; k++) {
    const [a, b] = [at[k - 1]!, at[k]!];
    if (Math.abs(y[b]! - y[a]!) < TURN) continue;
    const [from, to] = trim(y, a, b);
    if (!chapters.length && from >= QUIET_PLIES) quiet(0, from);
    const rise = y[b]! > y[a]!;
    // Chances only fall on a side's own move, so a turn is the doing of whoever lost by it.
    const by = rise ? other(side) : side;
    const theirs = Array.from({ length: to - from }, (_, i) => from + i).filter((p) => g.plies[p]!.color === by);
    const main = theirs.reduce<number | undefined>((m, p) => (m === undefined || cost(p) > cost(m) ? p : m), undefined);
    const total = theirs.reduce((s, p) => s + cost(p), 0);
    // The engine can also change its mind about a position: then nobody did it.
    const alone = main !== undefined && cost(main) >= BIG && cost(main) >= ALONE * total;
    const mistakes = (alone ? [main] : theirs).filter((p) => MISTAKE.has(g.moves[p]!.cls)).length;
    const cause = alone ? causeOf(g.facts[main], g.plies[main + 1]?.san) : undefined;
    const prev = chapters.at(-1);
    chapters.push({
      id: '',
      kind: rise ? 'rise' : 'fall',
      from,
      to,
      start: Math.round(y[from]!),
      end: Math.round(y[to]!),
      phase: phaseAt(alone ? main : Math.floor((from + to - 1) / 2)),
      ...(alone ? { ply: main } : {}),
      ...(cause ? { cause } : {}),
      moves: theirs.length,
      mistakes,
      ...(!mistakes && theirs.length && theirs.every((p) => cost(p) < TURN) ? { gradual: true as const } : {}),
      ...(!alone && phaseAt(to) === 'endgame' && g.plies.slice(from, to + PROMOTES).some((p) => p.color !== by && p.san.includes('=')) ? { promoted: true as const } : {}),
      ...net(g, from, to, side),
      ...(prev && prev.kind !== 'quiet' && to - prev.to <= STRAIGHT_BACK && Math.abs(y[to]! - y[from]!) >= 0.6 * Math.abs(prev.end - prev.start) ? { straightBack: true as const } : {}),
    });
    last = to;
  }
  if (!chapters.length) quiet(0, n);
  merge(chapters);
  chapters.forEach((c, i) => (c.id = `c${i + 1}`));

  let leadChanges = 0;
  let lead: boolean | undefined;
  for (const v of y) {
    const now = v >= CLEARLY ? true : v <= 100 - CLEARLY ? false : undefined;
    if (now === undefined) continue;
    if (lead !== undefined && now !== lead) leadChanges++;
    lead = now;
  }

  const falls = chapters.map((c, i) => ({ c, i })).filter(({ c }) => c.kind === 'fall' || (c.kind === 'wild' && c.start - c.end >= TURN));
  const costly = falls.sort((a, b) => b.c.start - b.c.end - (a.c.start - a.c.end))[0]?.i;
  const good = goodOf(g, side, y, chapters, last, phaseAt, winner);
  // Else the clock may have had its part in the last fall, when that lost the game.
  const lastFall = winner && winner !== side ? chapters.map((c) => c.kind).lastIndexOf('fall') : -1;
  const late = lastFall >= 0 && lastFall !== costly ? clockOf(g, side, chapters[lastFall]!) : undefined;
  const clock = (costly === undefined ? undefined : clockOf(g, side, chapters[costly]!)) ?? (late?.kind === 'short' ? { ...late, late: true as const } : undefined);
  const before = y.slice(0, n);
  return {
    side,
    mine: !!myColor,
    result: !winner ? 'draw' : winner === side ? 'win' : 'loss',
    end: endOf(g),
    final: Math.round(y[n]!),
    high: Math.round(Math.max(...before)),
    low: Math.round(Math.min(...before)),
    leadChanges,
    chapters,
    ...(costly === undefined ? {} : { costly }),
    ...(good ? { good } : {}),
    ...(clock ? { clock } : {}),
    ...(winner && n - last >= 10 && y.slice(last).every((v) => (winner === side ? v : 100 - v) >= 65) ? { held: true as const } : {}),
    ...(g.plies[n - 1]!.color !== side && MISTAKE.has(g.moves[n - 1]!.cls) && y[n]! >= CLEARLY ? { lastGift: true as const } : {}),
  };
}

/** What the teller did best: a way back, a move few would find, a clean finish, or a long run of good moves. */
function goodOf(g: StoryInput, side: Color, y: readonly number[], chapters: readonly Chapter[], last: number, phaseAt: (p: number) => Phase, winner?: Color): Good | undefined {
  const own = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i).filter((p) => g.plies[p]!.color === side);
  const slips = (from: number, to: number) => own(from, to).filter((p) => isError(g.moves[p]!.cls) || y[p]! - y[p + 1]! >= 10).length;
  const climb = chapters
    .filter((c) => c.kind === 'rise' && c.ply === undefined && c.start <= 30 && c.end >= 45 && own(c.from, c.to).length >= 3 && !slips(c.from, c.to))
    .sort((a, b) => b.end - b.start - (a.end - a.start))[0];
  if (climb) return { kind: 'climb', phase: climb.phase, at: climb.from, start: climb.start, end: climb.end };

  let hard: { ply: number; score: number } | undefined;
  g.moves.forEach((m, i) => {
    if (g.plies[i]!.color !== side || isError(m.cls)) return;
    const score = m.cls === 'brilliant' ? 3 : m.cls === 'great' ? 2 : m.group === 'credit' ? 1 + (1 - (m.peers?.share ?? 1)) : 0;
    if (score > (hard?.score ?? 0)) hard = { ply: i, score };
  });
  if (hard && hard.score >= 2) return { kind: 'hard-move', phase: phaseAt(hard.ply), at: hard.ply + 1 };

  const n = g.plies.length;
  if (winner === side && y[last]! >= 80 && own(last, n).length >= 8 && !slips(last, n)) return { kind: 'clean-finish', phase: phaseAt(n - 1), at: last, moves: own(last, n).length };
  if (hard) return { kind: 'hard-move', phase: phaseAt(hard.ply), at: hard.ply + 1 };

  let best: { from: number; to: number; n: number } | undefined;
  let from = 0;
  let run = 0;
  g.moves.forEach((m, i) => {
    if (g.plies[i]!.color !== side) return;
    if (m.cls === 'forced') return;
    if (isError(m.cls) || m.cls === 'book' || y[i]! - y[i + 1]! > 3) {
      run = 0;
      return;
    }
    if (!run) from = i;
    run++;
    if (run > (best?.n ?? 0)) best = { from, to: i, n: run };
  });
  if (!best || best.n < 6) return undefined;
  const [since, phase] = [phaseAt(best.from), phaseAt(best.to)];
  return { kind: 'run', phase, at: best.from, moves: best.n, ...(since !== phase ? { since } : {}) };
}

/** What the clock had to do with the costly part: short of time while the other side wasn't, or a big move played at once with time in hand. */
function clockOf(g: StoryInput, side: Color, c: Chapter): Clock | undefined {
  const base = (g.game.timeControl?.baseSec ?? 0) * 1000;
  if (!base || g.game.timeControl?.dailySec) return undefined;
  const before = (pos: number, color: Color): number | undefined => {
    for (let p = pos - 1; p >= 0; p--) if (g.plies[p]!.color === color) return g.plies[p]!.clockMs;
    return base;
  };
  const [startMs, endMs, theirsMs] = [before(c.from, side), before(c.to, side), before(c.to, other(side))];
  if (startMs === undefined || endMs === undefined || theirsMs === undefined) return undefined;
  if (c.ply !== undefined) {
    const spentMs = g.plies[c.ply]!.timeSpentMs;
    if (spentMs !== undefined && spentMs < 5000 && base >= 180_000 && endMs >= 0.4 * base) return { kind: 'fast', spentMs, leftMs: endMs };
  }
  if (endMs <= 0.25 * base && theirsMs >= 2 * endMs) return { kind: 'short', startMs, endMs, theirsMs };
  return undefined;
}
