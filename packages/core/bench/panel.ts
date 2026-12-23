import { attacks } from 'chessops/attacks';
import type { Color as CColor, Role } from 'chessops/types';
import { parseSquare } from 'chessops/util';
import { positionFromFen } from '../chess/position';
import { attackersTo } from '../chess/see';
import { balanceOf } from '../positional/balance';
import type { EngineEval } from '../types';

/**
 * Checks what "Why is White better?" says against the board itself, reading
 * the sentence as a person would and sharing none of the code that wrote it.
 */
const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
const COUNT: Record<string, number> = { a: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const sq = (s: string) => parseSquare(s)!;
const [file, rank] = [(s: number) => s & 7, (s: number) => s >> 3];

export interface Statement {
  what: string;
  ok: boolean;
  text: string;
}

export function auditPanel(fen: string, ev: EngineEval | undefined): { shown: boolean; statements: Statement[] } {
  const b = balanceOf(fen, ev);
  const out: Statement[] = [];
  if (!b) return { shown: false, statements: out };
  const p = positionFromFen(fen).board;
  const ahead = (c: CColor, a: number, of: number) => (c === 'white' ? rank(a) > rank(of) : rank(a) < rank(of));
  const pawns = (c: CColor) => [...p.pieces(c, 'pawn')];
  for (const { text: t, arrows } of [...b.lines, ...(b.but ? [b.but] : [])]) {
    const check = (what: string, ok: boolean) => out.push({ what, ok, text: `${fen} "${t}"` });
    const own: CColor = t.startsWith('White') ? 'white' : 'black';
    const enemy: CColor = own === 'white' ? 'black' : 'white';
    if (/under attack and nothing protects/.test(t)) {
      for (const m of t.matchAll(/on ([a-h][1-8])/g)) check('attacked and unprotected', p.getColor(sq(m[1]!)) === own && attackersTo(p, sq(m[1]!), own).isEmpty() && attackersTo(p, sq(m[1]!), enemy).nonEmpty());
    }
    if (/^(White|Black)'s king is (in more|still)/.test(t)) {
      const k = p.kingOf(own)!;
      const near = (x: number) => Math.max(Math.abs(file(x) - file(k)), Math.abs(rank(x) - rank(k))) <= 1;
      for (const a of arrows) check('aims at the king', p.getColor(sq(a.from)) === enemy && [...attacks(p.get(sq(a.from))!, sq(a.from), p.occupied)].some(near));
      const files = /covers it on the (.+?)-files?/.exec(t)?.[1]?.match(/\b[a-h]\b/g) ?? [];
      for (const f of files) check('no pawn covers the king', !pawns(own).some((s) => file(s) === f.charCodeAt(0) - 97 && ahead(own, s, k)));
    }
    const passer = /pawn on ([a-h][1-8]) is \w+ steps? from/.exec(t)?.[1];
    if (passer) check('no enemy pawn can stop it', !pawns(enemy).some((s) => Math.abs(file(s) - file(sq(passer))) <= 1 && ahead(own, s, sq(passer))));
    const post = /knight on ([a-h][1-8]) can't be chased/.exec(t)?.[1];
    if (post) check("can't be chased away", !pawns(enemy).some((s) => Math.abs(file(s) - file(sq(post))) === 1 && ahead(own, s, sq(post))));
    if (/no pawns? next to/.test(t)) for (const m of t.matchAll(/\b([a-h][1-8])\b/g)) check('no pawn next to it', p.getRole(sq(m[1]!)) === 'pawn' && !pawns(own).some((s) => Math.abs(file(s) - file(sq(m[1]!))) === 1));
    const [up, has, against] = [/^(?:White|Black) is (.+) up\.$/.exec(t)?.[1], ...(/^(?:White|Black) has (an? .+|two .+|three .+) for (.+?)(?:\.|, but .+)$/.exec(t)?.slice(1) ?? [])];
    if (up || has) {
      const said = (s = '') => [...s.matchAll(/\b(a|two|three|four|five|six|seven|eight) (pawn|knight|bishop|rook|queen)/g)].reduce((n, m) => n + COUNT[m[1]!]! * VALUE[m[2] as Role], 0);
      const worth = (c: CColor) => [...p[c]].reduce((n, s) => n + VALUE[p.getRole(s)!], 0);
      check('material', said(up ?? has) - said(against) === worth(own) - worth(enemy));
    }
  }
  return { shown: true, statements: out };
}
