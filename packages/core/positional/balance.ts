import type { Color as CColor, Role } from 'chessops/types';
import { isCaptureMove, lineMaterial } from '../chess/line';
import { materialFor } from '../chess/material';
import { pvToSan, tryPositionFromFen } from '../chess/position';
import { keptCaptures } from '../explain/reasons';
import { PIECE } from '../explain/phrases';
import { evalWinWhite } from '../maths/winprob';
import type { PieceRef } from '../tactics/motifs';
import type { EngineEval } from '../types';
import { materialGap, points as worth, pointsOf, type Extra, type Point } from './points';

/**
 * "Why is White better?" for any position the engine has looked at: up to
 * three plain points, each of which can be seen on the board. When what can be
 * seen doesn't point the same way as the engine, it says that, and shows the
 * moves the engine is counting on, instead of making up a reason.
 */
export type Who = 'you' | 'opponent' | 'neutral';

export interface BalanceLine {
  text: string;
  /** Squares to ring and arrows to draw while this line is pointed at. */
  rings: string[];
  arrows: { from: string; to: string }[];
  /** The side it helps. */
  side: CColor;
}

export interface Balance {
  /** The side that's better, or undefined when it's about even. */
  side?: CColor;
  /** "White is better", "You are winning", "It's about even". */
  headline: string;
  /** The question a button asks: "Why is White better?" */
  question: string;
  lines: BalanceLine[];
  /** What the other side has to set against it. */
  but?: BalanceLine;
}

const other = (c: CColor): CColor => (c === 'white' ? 'black' : 'white');
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const and = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Names {
  /** "White", "You", "Your opponent". */
  subj(c: CColor): string;
  /** "White's", "your", "your opponent's". */
  poss(c: CColor): string;
  you(c: CColor): boolean;
}

/** `me` is the reader's side, when the game is theirs. */
function names(me?: CColor): Names {
  return {
    subj: (c) => (me ? (c === me ? 'you' : 'your opponent') : cap(c)),
    poss: (c) => (me ? (c === me ? 'your' : "your opponent's") : `${cap(c)}'s`),
    you: (c) => c === me,
  };
}

/** "a knight and two pawns" */
function amount(xs: readonly Extra[]): string {
  return and(xs.map((x) => (x.n === 1 ? `a ${PIECE[x.role]}` : `${NUMBER[x.n] ?? x.n} ${PIECE[x.role]}s`)));
}

/** "White is a knight up", "White has a rook for a bishop and a pawn". */
function materialText(b: Parameters<typeof materialGap>[0], side: CColor, n: Names): string | undefined {
  let [mine, theirs] = [materialGap(b)[side], materialGap(b)[other(side)]];
  // A knight for a bishop is an even swap: leave it out.
  const [kn, bi]: Role[] = ['knight', 'bishop'];
  for (const [x, y] of [[kn, bi], [bi, kn]] as const) {
    const a = mine.find((e) => e.role === x);
    const c = theirs.find((e) => e.role === y);
    const k = a && c ? Math.min(a.n, c.n) : 0;
    const less = (es: Extra[], r?: Role) => es.map((e) => (e.role === r ? { ...e, n: e.n - k } : e)).filter((e) => e.n);
    [mine, theirs] = [less(mine, x), less(theirs, y)];
  }
  if (worth(mine) - worth(theirs) < 1) return undefined;
  const be = n.you(side) ? 'are' : 'is';
  const have = n.you(side) ? 'have' : 'has';
  if (!theirs.length) return `${cap(n.subj(side))} ${be} ${amount(mine)} up.`;
  return `${cap(n.subj(side))} ${have} ${amount(mine)} for ${amount(theirs)}.`;
}

const on = (p: PieceRef) => `${PIECE[p.role]} on ${p.square}`;

function pointText(p: Point, n: Names): string {
  const me = cap(n.subj(p.side));
  const mine = n.poss(p.side);
  const have = n.you(p.side) ? 'have' : 'has';
  const them = other(p.side);
  const theirs = n.poss(them);
  switch (p.kind) {
    case 'king': {
      const by = p.by ?? [];
      const aim = by.length ? `${mine} ${and(by.slice(0, 3).map((x) => PIECE[x.role]))} ${by.length === 1 ? 'aims' : 'aim'} at the squares around it` : '';
      const files = p.files?.length ? `no pawn covers it on the ${and(p.files)}-file${p.files.length > 1 ? 's' : ''}` : '';
      const lead = p.stranded ? `${cap(theirs)} king is still in the middle and can't castle any more` : `${cap(theirs)} king is in more danger`;
      const more = and([files, aim].filter(Boolean));
      return more ? `${lead}: ${more}.` : `${lead}.`;
    }
    case 'passed-pawn': {
      const s = p.pieces[0]!.square;
      const steps = p.side === 'white' ? 8 - Number(s[1]) : Number(s[1]) - 1;
      return `${cap(mine)} pawn on ${s} is ${steps === 1 ? 'one step' : `${NUMBER[steps]} steps`} from becoming a queen, and no enemy pawn can stop it.`;
    }
    case 'unprotected':
      return p.pieces.length === 1
        ? `${cap(theirs)} ${on(p.pieces[0]!)} is under attack and nothing protects it.`
        : `${cap(theirs)} ${and(p.pieces.map(on))} are under attack and nothing protects them.`;
    case 'room': {
      const stuck = p.pieces[0] ? ` ${cap(theirs)} ${on(p.pieces[0])} has no safe square at all.` : '';
      return `${cap(mine)} pieces have more room: ${p.n![0]} squares to go to, against ${p.n![1]}.${stuck}`;
    }
    case 'development':
      return `${me} ${have} brought out ${NUMBER[p.n![0]]} of the four knights and bishops; ${n.subj(them)} ${n.you(them) ? 'have' : 'has'} brought out ${p.n![1] === 0 ? 'none' : NUMBER[p.n![1]]}.`;
    case 'isolated':
      return p.pieces.length === 1
        ? `${cap(theirs)} pawn on ${p.pieces[0]!.square} has no pawn next to it, so only pieces can protect it.`
        : `${cap(theirs)} pawns on ${and(p.pieces.map((x) => x.square))} have no pawns next to them, so only pieces can protect them.`;
    case 'doubled': {
      const files = [...new Set(p.pieces.map((x) => x.square[0]!))].sort();
      return `${cap(theirs)} pawns are doubled on the ${and(files)}-file${files.length > 1 ? 's' : ''}, one behind the other.`;
    }
    case 'outpost':
      return `${cap(mine)} knight on ${p.pieces[0]!.square} can't be chased away by a pawn.`;
    case 'open-file':
      return `${cap(mine)} rook has the open ${p.pieces[0]!.square[0]}-file to itself.`;
    case 'seventh':
      return `${cap(mine)} ${p.pieces.length > 1 ? 'rooks have' : 'rook has'} reached the ${p.side === 'white' ? 'seventh' : 'second'} rank, where the pawns started.`;
    case 'bishop-pair':
      return `${me} ${have} both bishops, and ${n.subj(them)} ${n.you(them) ? "don't" : "doesn't"}.`;
    case 'centre':
      return `${cap(mine)} pawn${p.pieces.length > 1 ? 's' : ''} on ${and(p.pieces.map((x) => x.square))} hold${p.pieces.length > 1 ? '' : 's'} more of the middle.`;
    case 'king-active':
      return `${cap(mine)} king is closer to the middle, where it's strong in an endgame.`;
  }
}

function draw(p: Point): Pick<BalanceLine, 'rings' | 'arrows'> {
  if (p.kind === 'king') return { rings: [p.pieces[0]!.square], arrows: (p.by ?? []).slice(0, 3).map((x) => ({ from: x.square, to: p.pieces[0]!.square })) };
  if (p.kind === 'passed-pawn') {
    const s = p.pieces[0]!.square;
    return { rings: [s], arrows: [{ from: s, to: `${s[0]}${p.side === 'white' ? 8 : 1}` }] };
  }
  return { rings: p.pieces.map((x) => x.square), arrows: [] };
}

/** Win chances closer than this to even are "about even". */
const EVEN = 5;

function headlineOf(side: CColor | undefined, lead: number, mate: number | undefined, n: Names): Pick<Balance, 'headline' | 'question'> {
  if (!side) return { headline: "It's about even", question: 'What does each side have?' };
  const be = n.you(side) ? 'are' : 'is';
  const how = lead < 15 ? 'a little better' : lead < 30 ? 'better' : 'winning';
  if (mate) return { headline: `${cap(n.subj(side))} ${n.you(side) ? 'have' : 'has'} mate in ${mate}`, question: `Why ${be} ${n.subj(side)} winning?` };
  return { headline: `${cap(n.subj(side))} ${be} ${how}`, question: `Why ${be} ${n.subj(side)} ${how}?` };
}

/** The headline and its reasons for a position, or undefined when there's no evaluation or the game is over. `me` is the reader's side. */
export function balanceOf(fen: string, ev: EngineEval | undefined, me?: CColor): Balance | undefined {
  const pos = tryPositionFromFen(fen);
  const top = ev?.lines[0];
  if (!pos || !ev || !top || ev.terminal || !top.pvUci.length) return undefined;
  const n = names(me);
  const win = evalWinWhite(ev);
  const side: CColor | undefined = Math.abs(win - 50) < EVEN ? undefined : win > 50 ? 'white' : 'black';
  const sign = side === 'black' ? -1 : 1;
  const mate = top.mateWhite === undefined ? undefined : Math.abs(top.mateWhite);
  const head = headlineOf(side, Math.abs(win - 50), mate, n);
  const san = (k: number) => pvToSan(fen, top.pvUci, k);
  const line = (text: string, s: CColor, extra: Partial<BalanceLine> = {}): BalanceLine => ({ text, side: s, rings: [], arrows: [], ...extra });
  const first = { from: top.pvUci[0]!.slice(0, 2), to: top.pvUci[0]!.slice(2, 4) };

  if (mate && side) {
    const shown = san(Math.min(5, mate * 2 - (pos.turn === side ? 1 : 0)));
    return { side, ...head, lines: [line(`The quickest way is ${shown.join(' ')}${shown.length < mate * 2 - 1 ? ' and so on' : ''}.`, side, { arrows: [first] })] };
  }

  const lines: BalanceLine[] = [];
  // ---- Material, once what is hanging has been taken ----
  const now = materialFor(pos, 'white');
  const net = Math.min(...[8, 10].map((k) => lineMaterial(fen, top.pvUci, k).net));
  const wins = net >= 1 ? keptCaptures(fen, top.pvUci, 8, pos.turn).find((k) => k.ply === 0 && Math.abs(k.value - net) <= 1) : undefined;
  const settles = now + (pos.turn === 'white' ? 1 : -1) * Math.max(net, 0);
  const turn = cap(n.subj(pos.turn));
  if (side) {
    const text = now * sign >= 1 ? materialText(pos.board, side, n) : undefined;
    if (text) lines.push(line(text, side));
    if (side === pos.turn && net >= 2) {
      const move = san(1)[0]!;
      const gets = wins ? `wins the ${on(wins.piece)}${wins.forRole ? ` for the ${PIECE[wins.forRole]}` : ''}` : 'wins material by force';
      // Taking back what was just taken wins nothing.
      if (settles * sign >= 1) lines.push(line(wins ? `It's ${n.poss(pos.turn)} move, and ${move} ${gets}.` : `It's ${n.poss(pos.turn)} move, and ${san(5).join(' ')} ${gets}.`, side, { arrows: [first] }));
      else if (settles === 0 && wins) lines.push(line(`It's ${n.poss(pos.turn)} move, and ${move} makes the material even again.`, side, { arrows: [first] }));
    }
  }

  // ---- What can be seen on the board ----
  // Halfway through an exchange or in check, look once it has calmed down.
  let calm = pos;
  if (pos.isCheck() || isCaptureMove(pos, top.pvUci[0]!) || (net >= 2 && side === pos.turn)) {
    const end = lineMaterial(fen, top.pvUci, 1).final;
    if (end && !end.isCheck()) calm = end as typeof pos;
  }
  const seen = pointsOf(calm);
  // A point has to be true of the board in front of the reader, not only of the calm one after it.
  const here = calm === pos ? seen : pointsOf(pos);
  const all = (seen?.points ?? []).flatMap((p) => {
    if (calm === pos) return [p];
    // In check there is nothing to compare with, so nothing is said.
    return here?.points.filter((q) => q.kind === p.kind && q.side === p.side).slice(0, 1) ?? [];
  });
  const say = (p: Point) => line(pointText(p, n), p.side, draw(p));

  if (!side) {
    const each = (['white', 'black'] as const).map((c) => all.find((p) => p.side === c)).filter((p): p is Point => !!p);
    const up = Math.abs(now) >= 1 ? materialText(pos.board, now > 0 ? 'white' : 'black', n) : undefined;
    if (up) lines.push(line(up, now > 0 ? 'white' : 'black'));
    // With material uneven, what the other side has for it is the point.
    lines.push(...each.filter((p) => !up || p.side !== (now > 0 ? 'white' : 'black')).map(say));
    if (net >= 2 && wins && now * (pos.turn === 'white' ? 1 : -1) < 0) lines.push(line(`${turn} can take the ${on(wins.piece)} with ${san(1)[0]}.`, pos.turn, { arrows: [first] }));
    if (!lines.length) lines.push(line('Nothing stands out for either side.', 'white'));
    return { ...head, lines };
  }

  const agrees = seen && (seen.total + settles) * sign > 0;
  if (agrees) for (const p of all.filter((x) => x.side === side).slice(0, 3 - lines.length)) lines.push(say(p));
  const best = all.find((p) => p.side !== side && p.weight >= 0.35);
  const but = lines.length && best ? say(best) : undefined;
  if (!lines.length) {
    const down = now * sign <= -1 ? materialText(pos.board, other(side), n) : undefined;
    const shown = san(6).join(' ');
    // What the side that's better is sure to come out with, over the engine's line.
    const gain = pos.turn === side ? net : Math.min(...[8, 10].map((k) => -lineMaterial(fen, top.pvUci, k).net));
    const takes = pos.turn === side && gain === 1 && isCaptureMove(pos, top.pvUci[0]!);
    const why = takes
      ? `${down ? `${down.slice(0, -1)}, but it's` : "It's"} ${n.poss(side)} move, and ${san(1)[0]} wins a pawn.`
      : gain >= 1
        ? `${down ? `${down.slice(0, -1)}, but ` : ''}${n.subj(side)} ${n.you(side) ? 'win' : 'wins'} ${gain === 1 ? 'a pawn' : 'material'} in the next few moves: ${shown}.`
        : `${down ? `${down.slice(0, -1)}, but the next few moves matter more` : 'No single thing stands out. The engine would go on'}${down ? ': ' : ' with '}${shown}.`;
    lines.push(line(cap(why), side, { arrows: [first] }));
  }
  return { side, ...head, lines, ...(but ? { but } : {}) };
}
