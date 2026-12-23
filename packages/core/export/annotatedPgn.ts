import { ChildNode, Node, makeComment, makePgn, type PgnNodeData } from 'chessops/pgn';
import type { EngineEval, Game, MoveClass, Ply } from '../types';
import { pvToSan } from '../chess/position';

export const NAG: Partial<Record<MoveClass, number>> = {
  brilliant: 3, // !!
  great: 1, // !
  inaccuracy: 6, // ?!
  mistake: 2, // ?
  miss: 2, // ?
  blunder: 4, // ??
};

const WITH_TEXT: ReadonlySet<MoveClass> = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder']);
const WITH_VARIATION: ReadonlySet<MoveClass> = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

export interface ExportInput {
  game: Game;
  plies: Ply[];
  /** Evaluations of positions 0..N. */
  evals: (EngineEval | undefined)[];
  classes?: MoveClass[];
  /** Explanation text per ply. */
  texts?: string[];
  /** A line for a move that isn't an error but says something: a finer point, or a good find. */
  notes?: (string | undefined)[];
  annotator: string;
  /** Plies in the best-line variation added after errors. */
  variationPlies?: number;
}

function evaluation(ev: EngineEval | undefined) {
  const l = ev?.lines[0];
  if (!l || ev?.terminal) return undefined;
  if (l.mateWhite !== undefined) return { mate: l.mateWhite };
  if (l.cpWhite === undefined || Math.abs(l.cpWhite) >= 50_000) return undefined;
  return { pawns: Math.round(l.cpWhite) / 100 };
}

/** PGN with [%eval] and [%clk] per move, NAGs, explanations and best-line variations. */
export function annotatedPgn(input: ExportInput): string {
  const { game, plies, evals } = input;
  const headers = new Map<string, string>();
  const order = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result'];
  for (const k of order) headers.set(k, game.headers[k] ?? (k === 'Result' ? game.result : '?'));
  for (const [k, v] of Object.entries(game.headers)) if (!headers.has(k)) headers.set(k, v);
  headers.set('Annotator', input.annotator);

  const root = new Node<PgnNodeData>();
  let parent: Node<PgnNodeData> = root;
  plies.forEach((p, i) => {
    const cls = input.classes?.[i];
    const text = cls && WITH_TEXT.has(cls) ? input.texts?.[i] : input.notes?.[i];
    const comment = makeComment({
      evaluation: evaluation(evals[i + 1]),
      clock: p.clockMs !== undefined ? p.clockMs / 1000 : undefined,
      text,
    });
    const node = new ChildNode<PgnNodeData>({
      san: p.san,
      comments: comment ? [comment] : undefined,
      nags: cls && NAG[cls] ? [NAG[cls]!] : undefined,
    });
    parent.children.push(node);

    const best = evals[i]?.lines[0];
    if (cls && WITH_VARIATION.has(cls) && best && best.pvUci[0] && best.pvUci[0] !== p.uci) {
      const sans = pvToSan(p.fenBefore, best.pvUci, input.variationPlies ?? 6);
      let v: Node<PgnNodeData> = parent;
      sans.forEach((san, k) => {
        const c = new ChildNode<PgnNodeData>({
          san,
          comments: k === 0 ? [makeComment({ evaluation: evaluation(evals[i]) })] : undefined,
        });
        v.children.push(c);
        v = c;
      });
    }
    parent = node;
  });
  return makePgn({ headers, moves: root });
}
