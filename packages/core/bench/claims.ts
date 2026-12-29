import { contrasts, type GainKind, type HarmKind } from '../explain/contrast';
import { CONTRAST_CLAIMS } from '../explain/validate';
import { attacks } from 'chessops/attacks';
import { parseSan } from 'chessops/san';
import { parseSquare } from 'chessops/util';
import { PIECE_VALUE } from '../chess/material';
import type { ExplainFacts } from '../explain/facts';
import { isError } from '../classify/classify';
import { lineMaterial } from '../chess/line';
import { ahead } from '../explain/outlook';
import { fenOf, legalMoveFromUci, standardUci, tryPositionFromFen } from '../chess/position';
import { evalWinWhite, forSide } from '../maths/winprob';
import type { EngineEval } from '../types';
import { terminalEval } from '../uci/terminal';
import { fenSearch, type BenchEngine, type Search } from './engine';
import type { Reviewed } from './review';

/**
 * Reads the concrete claims out of each explanation and checks them against
 * searches much deeper than the review's. It works on the words themselves,
 * so it doesn't share the review's idea of what is true. The exception is what
 * separates two moves (contrast.ts): there it asks whether the same difference
 * is still found in the deeper lines, with the same detector.
 */
export interface Claim {
  kind: string;
  game: string;
  move: string;
  text: string;
  fen: string;
  holds: boolean;
  note: string;
}

const CHECK_NODES = 4_000_000;
/** Plies of a line material is counted over (more while captures continue). */
const PLIES = 8;

interface Pending {
  kind: string;
  r: Reviewed;
  ply: number;
  at: 'before' | 'after';
  san?: string;
  /** Points of material the claim needs. */
  need?: number;
  mate?: number;
  /** A difference between the move and the better one (contrast.ts), or between a good move and the next best. */
  differs?: { kind: HarmKind | GainKind; square?: string; from: 'harms' | 'gains' | 'sets' };
}

function readClaims(r: Reviewed): Pending[] {
  const out: Pending[] = [];
  r.moves.forEach((c, ply) => {
    const f = r.facts[ply];
    const said = `${r.text[ply] ?? ''} ${r.notes[ply] ?? ''}`;
    const claim = (p: Omit<Pending, 'r' | 'ply'>) => out.push({ ...p, r, ply });
    // Every difference that is put into words, on any move.
    for (const from of ['harms', 'gains', 'sets'] as const) {
      for (const x of (from === 'sets' ? f?.sets : f?.contrast?.[from]) ?? []) {
        const re = CONTRAST_CLAIMS.find(([ks]) => ks.includes(x.kind))?.[1];
        if (re?.test(said) && (!x.san || said.includes(x.san))) claim({ kind: `${from === 'harms' ? 'lets happen' : from === 'gains' ? 'better move' : 'good move'}: ${x.kind}`, at: 'before', san: from === 'sets' ? undefined : f!.bestSan, differs: { kind: x.kind, square: x.square ?? x.target?.square ?? x.piece?.square, from } });
      }
    }
    const note = r.notes[ply];
    const w = note && /point: (\S+) was stronger\. It (?:wins|leads to winning) (.+?)\.$/.exec(note);
    if (w) claim({ kind: 'finer point: it wins', at: 'before', san: w[1], need: /pawn/.test(w[2]!) ? 1 : 2 });
    if (!isError(c.cls)) return;
    const t = r.text[ply]!;
    const add = (p: Omit<Pending, 'r' | 'ply'>) => out.push({ ...p, r, ply });
    let m: RegExpExecArray | null;
    if ((m = /Better was ([^\s,]+?)[,.](?:\s|$)/.exec(`${t} `))) add({ kind: 'better was X', at: 'before', san: m[1] });
    if ((m = /Better was (\S+), which avoids it/.exec(t))) add({ kind: 'the better move avoids mate', at: 'before', san: m[1] });
    if ((m = /allows mate in (\d+)/i.exec(t))) add({ kind: 'allows mate in N', at: 'after', mate: Number(m[1]) });
    if (/\ballows \S+#[.,]/.test(t)) add({ kind: 'allows mate in N', at: 'after', mate: 1 });
    if ((m = /, but (\S+) puts it off for longer/.exec(t))) add({ kind: 'X puts the mate off', at: 'before', san: m[1] });
    if ((m = /(\S+) was mate in (\d+)/i.exec(t))) add({ kind: 'there was mate in N', at: 'before', san: m[1], mate: Number(m[2]) });
    if ((m = /misses mate in (\d+) with (\S+?)[.,]?(?:\s|$)/i.exec(t))) add({ kind: 'there was mate in N', at: 'before', san: m[2], mate: Number(m[1]) });
    if (
      (m = /(?:where|and|deal with it:) (?!the )(\S+) wins (?:it|the (?:pawn|knight|bishop|rook|queen) on \S+?)(?: for the \w+)?(?: with check)?[.,]/.exec(t)) ||
      (m = /lets (\S+) win the \w+ on/.exec(t)) ||
      (m = /but (\S+) wins the \w+ for it/.exec(t))
    )
      add({ kind: 'X wins your piece', at: 'after', san: m[1], need: /the pawn on/i.test(t.split('Better')[0]!) ? 1 : 2 });
    if ((m = /^After this, (\S+)(?: [^.]*)? wins (a pawn|at least a pawn|material)/.exec(t))) add({ kind: `the reply wins ${m[2]!.replace('at least ', '')}`, at: 'after', san: m[1], need: m[2] === 'material' ? 2 : 1 });
    if ((m = /^This allows (\S+?), which (?:forks|pins|skewers|uncovers|wins)/.exec(t))) add({ kind: 'allows X, a tactic', at: 'after', san: m[1], need: 1 });
    if ((m = /^(?:This misses|After (?!this)\S+,) (\S+?),?(?: which)? (forks|pins|skewers|uncovers|wins)/.exec(t))) add({ kind: 'missed X, which wins', at: 'before', san: m[1], need: 1 });
    if (/the threat is/.test(t)) add({ kind: 'the threat, as the reason', at: 'after' });
    if ((m = /^After this, (\S+) wins the \w+ on/.exec(t))) add({ kind: 'X wins your piece', at: 'after', san: m[1], need: 2 });
    if ((m = /^After this, (\S+) traps the/.exec(t))) add({ kind: 'X traps your piece', at: 'after', san: m[1], need: 2 });
    if ((m = /^(?:This misses|After (?!this)\S+,) (\S+?),?(?: which)? traps/.exec(t)) || (m = /Better was (\S+?), which traps/.exec(t))) add({ kind: 'X traps their piece', at: 'before', san: m[1], need: 2 });
    if ((m = /, but (\S+) takes back, and a/.exec(t))) add({ kind: 'X takes back something worth more', at: 'after', san: m[1], need: 1 });
    if (/No piece is lost right away/.test(t)) add({ kind: 'no piece is lost right away', at: 'after' });
    if (/both sides play well/.test(t)) add({ kind: 'where it leads', at: 'before' });
  });
  return out;
}

/** Claims that are true or false on the board as it stands after the move (or, for a chase, the reply); undefined for the rest. */
function boardFact(d: NonNullable<Pending['differs']>, fen: string, uci: string, f: ExplainFacts): boolean | undefined {
  const hits = (at: string, m: string, target: string | undefined) => {
    const pos = tryPositionFromFen(at);
    const mv = pos && legalMoveFromUci(pos, m);
    if (!pos || !mv || !target) return false;
    pos.play(mv);
    const [from, to] = [parseSquare(m.slice(2, 4))!, parseSquare(target)!];
    const [by, on] = [pos.board.get(from), pos.board.get(to)];
    return !!by && !!on && by.color !== on.color && attacks(by, from, pos.board.occupied).has(to) && (on.role === 'pawn' ? by.role === 'pawn' : PIECE_VALUE[by.role] < PIECE_VALUE[on.role]);
  };
  if (d.kind === 'pawn-break' || (d.kind === 'chases' && d.from === 'sets')) return hits(fen, uci, d.square);
  if (d.kind === 'chased') {
    const x = f.contrast?.harms.find((h) => h.kind === 'chased');
    const pos = tryPositionFromFen(fen);
    const mv = pos && legalMoveFromUci(pos, uci);
    if (!pos || !mv || !x?.san) return false;
    pos.play(mv);
    const r = parseSan(pos, x.san);
    return !!r && hits(fenOf(pos), standardUci(pos, r), x.piece?.square);
  }
  return undefined;
}

export async function auditClaims(rs: Reviewed[], reference: (fen: string) => EngineEval, engine: BenchEngine): Promise<Claim[]> {
  const deep = (fen: string) => terminalEval(fen) ?? reference(fen);
  const pending = rs.flatMap(readClaims).map((p) => {
    const fen = p.at === 'before' ? p.r.plies[p.ply]!.fenBefore : p.r.plies[p.ply]!.fenAfter;
    const pos = tryPositionFromFen(fen);
    const mv = p.san && pos ? parseSan(pos, p.san) : undefined;
    const uci = mv && pos ? standardUci(pos, mv) : undefined;
    const search: Search | undefined = uci && deep(fen).lines[0]?.pvUci[0] !== uci ? { ...fenSearch(fen, CHECK_NODES, 1), searchmoves: [uci] } : undefined;
    return { ...p, fen, uci, search };
  });
  await engine.run(pending.flatMap((p) => (p.search ? [p.search] : [])), 'claims');

  return pending.map((p) => {
    const ply = p.r.plies[p.ply]!;
    const ev = p.search ? engine.peek(p.search)! : deep(p.fen);
    const line = ev.lines[0]!;
    const mover = ply.color;
    const win = (e: EngineEval) => forSide(evalWinWhite(e), mover);
    const mateFor = (side: 'w' | 'b') => line.mateWhite !== undefined && line.mateWhite > 0 === (side === 'w');
    const opp = mover === 'w' ? 'b' : 'w';
    const played = deep(ply.fenAfter);
    const net = (first: string[]) => lineMaterial(ply.fenBefore, first, PLIES).net;
    let holds = false;
    let note = '';
    if (p.differs) {
      const d = p.differs;
      const f = p.r.facts[p.ply]!;
      const mine = [ply.uci, ...(played.lines[0]?.pvUci ?? [])];
      const next = p.r.evals[p.ply]!.lines.find((l) => l.pvUci[0] && l.pvUci[0] !== ply.uci)?.pvUci ?? [];
      const c = d.from === 'sets' ? contrasts({ fenBefore: ply.fenBefore, phase: f.phase, played: [next], best: [mine] }) : contrasts({ fenBefore: ply.fenBefore, phase: f.phase, played: [mine], best: [line.pvUci] });
      // What stands on the board after the move needs no search: a pawn against a pawn, a piece hit by a smaller one.
      const onBoard = boardFact(d, d.from === 'gains' ? p.fen : ply.fenBefore, d.from === 'gains' ? p.uci! : ply.uci, p.r.facts[p.ply]!);
      const hit = (d.from === 'harms' ? c.harms : c.gains).find((x) => x.kind === d.kind);
      if (onBoard !== undefined) {
        holds = onBoard;
        note = 'read off the board';
      } else holds = !!hit && (!d.square || (hit.square ?? hit.target?.square ?? hit.piece?.square) === d.square);
      if (onBoard === undefined) note = hit ? `there, on ${hit.square ?? hit.target?.square}` : 'not there in the deeper search';
    } else if (p.san && !p.uci) note = `${p.san} is not legal there`;
    else if (p.kind === 'better was X') {
      const [x, y, top] = [win(ev), win(played), win(deep(ply.fenBefore))];
      holds = x >= y && x >= top - 5;
      note = `it ${x.toFixed(0)}, played ${y.toFixed(0)}, best ${top.toFixed(0)}`;
    } else if (p.kind === 'allows mate in N') {
      holds = mateFor(opp);
      note = `mate ${line.mateWhite}, said ${p.mate}`;
    } else if (p.kind === 'X puts the mate off') {
      const sooner = Math.abs(played.lines[0]?.mateWhite ?? 0);
      holds = !mateFor(opp) || Math.abs(line.mateWhite!) > sooner;
      note = `mate ${line.mateWhite}, after the move ${sooner}`;
    } else if (p.kind === 'the better move avoids mate') {
      holds = !mateFor(opp);
      note = `mate ${line.mateWhite}`;
    } else if (p.kind === 'there was mate in N') {
      holds = mateFor(mover) && Math.abs(line.mateWhite!) <= p.mate!;
      note = `mate ${line.mateWhite}, said ${p.mate}`;
    } else if (p.kind === 'the threat, as the reason') {
      const loss = -net([ply.uci, ...line.pvUci]);
      holds = loss >= 2 || mateFor(opp);
      note = `with best defence the material loss is ${loss}`;
    } else if (p.kind === 'no piece is lost right away') {
      const loss = -net([ply.uci, ...line.pvUci]);
      holds = loss < 3 && !mateFor(opp);
      note = `net loss ${loss}`;
    } else if (p.kind === 'where it leads') {
      // Does the same difference show in lines from a much deeper search?
      const o = p.r.facts[p.ply]!.outlook!;
      const [me, them] = mover === 'w' ? (['white', 'black'] as const) : (['black', 'white'] as const);
      const share = (l: string[]) => ahead(ply.fenBefore, l)?.seen.get(`${o.gives ? them : me}:${o.kind}`)?.share ?? 0;
      const [a, b] = [share([ply.uci, ...(played.lines[0]?.pvUci ?? [])]), share(line.pvUci)];
      holds = o.gives ? a > b : b > a;
      note = `${o.kind}: ${Math.round(a * 100)}% of the way after the move, ${Math.round(b * 100)}% after the better one`;
    } else if (p.at === 'after') {
      const loss = -net([ply.uci, ...line.pvUci]);
      holds = loss >= p.need! || mateFor(opp);
      note = `net loss ${loss}, needs ${p.need}`;
    } else {
      const gain = net(line.pvUci);
      holds = gain >= p.need! || mateFor(mover);
      note = `net gain ${gain}, needs ${p.need}`;
    }
    return { kind: p.kind, game: p.r.source.id, move: `${ply.moveNumber}${mover === 'w' ? '.' : '...'}${ply.san}`, text: `${p.r.text[p.ply]!}${p.r.notes[p.ply] ? ` ‖ ${p.r.notes[p.ply]}` : ''}`, fen: ply.fenBefore, holds, note };
  });
}
