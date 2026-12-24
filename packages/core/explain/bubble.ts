import type { MoveClass } from '../types';
import type { CoachPersona } from '../coach/prompt';
import type { Idea, IdeaKind } from '../ideas/ideas';
import type { Motif } from '../tactics/motifs';
import { outcomeRank } from '../chess/outcome';
import type { Peers } from '../level/level';
import type { ExplainFacts } from './facts';
import { motifPhrase, PIECE, primaryMotif } from './phrases';
import type { ThreatFact } from './reasons';
import { PIECE_VALUE } from '../chess/material';
import type { PieceRef } from '../tactics/motifs';
import type { Role } from 'chessops/types';
import type { PointKind } from '../positional/points';
import { tipFor, TIPS } from './tips';

/**
 * The one explanation of a move: a headline that gives the verdict once
 * ("d6 is good"), the evaluation, and one to three short sentences built only
 * from the move's facts, saying what happens and what was better. Written for
 * "you" (your move), "your opponent" (theirs) or the side's name when it isn't
 * known whose game it is. The Gemini coach may reword the sentence; it never
 * adds a second text.
 */
export type Perspective = 'you' | 'opponent' | 'neutral';

export interface BubbleOptions {
  perspective: Perspective;
  persona?: CoachPersona;
  /** This is the last move of opening theory: name the opening. */
  lastBook?: boolean;
}

export interface Bubble {
  headline: string;
  evalText: string;
  sentence: string;
  /** A second, quieter line: a finer point, a habit to build, or how many players at this level find a good move. */
  note?: string;
  /** For the player's own error: one thing to do next time. */
  tip?: string;
}

const HEADLINE: Record<MoveClass, string> = {
  brilliant: 'brilliant',
  great: 'great',
  best: 'best',
  excellent: 'excellent',
  good: 'good',
  book: 'a book move',
  inaccuracy: 'an inaccuracy',
  mistake: 'a mistake',
  miss: 'a miss',
  blunder: 'a blunder',
  forced: 'forced',
};

const ERROR = new Set<MoveClass>(['inaccuracy', 'mistake', 'blunder', 'miss']);

interface Ctx {
  f: ExplainFacts;
  persp: Perspective;
  persona: CoachPersona;
  /** Variant index, fixed per ply so a game always reads the same. */
  seed: number;
}

/** Fill a phrase: {S} subject, {s} lower-case subject, {P} possessive, {v:verb} conjugated verb, {k} key-value fields. */
function fill(t: string, c: Ctx, vars: Record<string, string> = {}): string {
  const you = c.persp === 'you';
  const subj = you ? 'You' : c.persp === 'opponent' ? 'Your opponent' : c.f.side;
  return t
    .replace(/\{S\}/g, subj)
    .replace(/\{s\}/g, you ? 'you' : c.persp === 'opponent' ? 'your opponent' : c.f.side)
    .replace(/\{P\}/g, you ? 'your' : 'their')
    .replace(/\{v:(\w+)\}/g, (_, v: string) => (you ? v : thirdPerson(v)))
    .replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}

function thirdPerson(v: string): string {
  if (v === 'have') return 'has';
  if (/(s|sh|ch|x|z|o)$/.test(v)) return `${v}es`;
  return `${v}s`;
}

const pick = <T,>(xs: readonly T[], seed: number): T => xs[seed % xs.length]!;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const sentence = (s: string) => `${cap(s.trim()).replace(/[.]+$/, '')}.`;

type Phrases = Partial<Record<CoachPersona | 'default', string[]>>;

/** Idea clauses per voice. No praise or blame words: the class carries the verdict. */
const IDEA: Record<IdeaKind, Phrases> = {
  develops: {
    default: ['{S} {v:develop} {P} {role}', '{S} {v:bring} {P} {role} into the game', '{S} {v:get} {P} {role} off its starting square'],
    strict: ['{S} {v:develop} the {role} to {sq}'],
    wit: ['the {role} leaves home for {sq}', '{P} {role} gets out of bed and goes to {sq}'],
    commentator: ['and {s} {v:bring} the {role} out to {sq}'],
  },
  castles: {
    default: ['{S} {v:castle} {wing}side to keep the king out of the middle', 'castling {wing}side tucks {P} king away and connects the rooks'],
    strict: ['{S} {v:castle} {wing}side'],
    wit: ['the king heads for the {wing}side, rook in tow'],
    commentator: ['and {s} {v:castle} {wing}side'],
  },
  'centre-pawn': {
    default: ['{S} {v:stake} a claim in the centre with the {file}-pawn', '{S} {v:push} the {file}-pawn into the centre'],
    strict: ['{S} {v:take} space in the centre'],
    commentator: ['and {s} {v:plant} a pawn in the centre on {sq}'],
  },
  'blocks-centre-pawn': {
    default: ['it blocks {P} {file}-pawn', 'it stands in front of {P} {file}-pawn'],
    wit: ['the {file}-pawn behind it is now stuck'],
  },
  'early-queen': {
    default: ['{S} {v:bring} the queen out before the knights and bishops', 'the queen comes out while the minor pieces are still at home'],
    strict: ['queen out early, minor pieces still at home'],
    wit: ['the queen goes for an early stroll while the minor pieces stay home'],
  },
  'moves-twice': {
    default: ['{S} {v:move} the same {role} twice while other pieces wait at home'],
    strict: ['same {role} twice in the opening'],
    wit: ['the {role} moves again while its friends are still at home'],
  },
  'king-walk': {
    default: ['moving the king gives up the right to castle', 'the king steps out and can no longer castle'],
    strict: ['the king moves and castling is gone'],
  },
  attacks: {
    default: ['{S} {v:attack} the {target} on {tsq}', '{S} {v:go} after the {target} on {tsq}'],
    strict: ['{S} {v:attack} the {target} on {tsq}'],
    commentator: ['and the {role} on {sq} goes after the {target} on {tsq}'],
  },
  defends: {
    default: ['{S} {v:protect} the {target} on {tsq}', '{S} {v:cover} the {target} on {tsq}'],
    strict: ['{S} {v:protect} the {target} on {tsq}'],
  },
  retreats: {
    default: ['{S} {v:move} the {role} out of danger', '{S} {v:take} the {role} to safety on {sq}'],
    wit: ['the {role} steps out of the line of fire'],
  },
  trades: {
    default: ['{S} {v:trade} {trade}', '{S} {v:swap} {trade}'],
    strict: ['{S} {v:trade} {trade}'],
  },
  'passed-pawn': {
    default: ['{S} {v:create} a passed pawn on {sq}', '{P} passed pawn moves up to {sq}'],
    strict: ['passed pawn on {sq}'],
    commentator: ['and the passed pawn marches to {sq}'],
  },
  'king-active': {
    default: ['{S} {v:bring} the king toward the centre, where it belongs in an endgame', 'the king steps toward the centre to join the fight'],
    strict: ['king to the centre, as an endgame demands'],
  },
  'takes-back': { default: ['{S} {v:take} back on {tsq}', '{S} {v:recapture} on {tsq}'] },
  takes: { default: ['{S} {v:take} the {target} on {tsq}'] },
  'escapes-check': { default: ['{S} {v:get} out of check'] },
  checks: { default: ['{S} {v:give} check'] },
  pins: { default: ['{S} {v:pin} the {target} on {tsq} to the king'] },
  'guards-pawn': { default: ['{S} {v:keep} the pawn on {tsq} safe', '{S} {v:look} after the pawn on {tsq}'] },
  'seventh-rank': { default: ['the rook reaches the {rank} rank, among the pawns'] },
  'open-file': { default: ['{S} {v:put} the rook on the {open} {file}-file'] },
  outpost: { default: ['the knight settles on {sq}, where no pawn can chase it away'] },
  blockades: { default: ['{S} {v:stop} the passed pawn on {tsq}'] },
  'offers-trade': { default: ['{S} {v:offer} a trade of {role}s'] },
  'opens-line': { default: ['it opens a path for the bishop on {tsq}'] },
  'clears-castling': { default: ['it clears the way to castle {wing}side'] },
  'backs-up': { default: ['{S} {v:back} up the pawn on {tsq}'] },
  'gains-space': { default: ['{S} {v:gain} space on the {area}'] },
  luft: { default: ['{S} {v:give} the king a way out from the back rank'] },
  'more-squares': { default: ['the {role} gets more squares from {sq}'] },
  'all-protected': { default: ['a quiet move that leaves nothing loose', '{S} {v:keep} everything protected', 'a waiting move, with every piece safe'] },
};

/** The same ideas as a clause about another move: "Better was Bb5, which …". */
const WHICH: Partial<Record<IdeaKind, string>> = {
  develops: 'develops the {role}',
  'centre-pawn': 'takes space in the centre',
  attacks: 'attacks the {target} on {tsq}',
  defends: 'protects the {target} on {tsq}',
  retreats: 'takes the {role} to safety',
  trades: 'trades {trade}',
  'passed-pawn': 'gets a passed pawn moving',
  'king-active': 'brings the king toward the centre',
  'takes-back': 'takes back on {tsq}',
  takes: 'takes the {target} on {tsq}',
  'escapes-check': 'gets out of check',
  checks: 'gives check',
  pins: 'pins the {target} on {tsq} to the king',
  'guards-pawn': 'keeps the pawn on {tsq} safe',
  'seventh-rank': 'puts the rook on the {rank} rank',
  'open-file': 'puts the rook on the {open} {file}-file',
  outpost: 'puts the knight on {sq}, where no pawn can chase it away',
  blockades: 'stops the passed pawn on {tsq}',
  'offers-trade': 'offers a trade of {role}s',
  'opens-line': 'opens a path for the bishop on {tsq}',
  'clears-castling': 'clears the way to castle {wing}side',
  'backs-up': 'backs up the pawn on {tsq}',
  'gains-space': 'gains space on the {area}',
  luft: 'gives the king a way out from the back rank',
  'more-squares': 'gives the {role} more squares',
};

/** What a move does, as up to two clauses: ["develops the bishop", "pins the knight on f6 to the king"]. */
function whichClauses(ideas: readonly Idea[] | undefined, max = 2): string[] {
  const out: string[] = [];
  // "Pins the knight and attacks the knight" is one thing, not two.
  const aimed = new Set<string>();
  for (const k of GOOD_ORDER) {
    const i = (ideas ?? []).find((x) => x.kind === k);
    const t = i && WHICH[k];
    if (!i || !t || (out.length && FILLER.has(k)) || (i.target && aimed.has(i.target.square))) continue;
    if (i.target) aimed.add(i.target.square);
    const vars = ideaVars(i);
    out.push(t.replace(/\{(\w+)\}/g, (m, v: string) => vars[v] ?? m));
    if (out.length >= max) break;
  }
  return out;
}

/** Only worth saying when there is nothing else. */
const FILLER = new Set<IdeaKind>(['more-squares', 'gains-space', 'luft', 'escapes-check', 'all-protected', 'backs-up']);

const GOOD_ORDER: IdeaKind[] = [
  'castles', 'takes-back', 'trades', 'develops', 'centre-pawn', 'pins', 'attacks', 'defends', 'retreats', 'takes', 'escapes-check', 'guards-pawn', 'passed-pawn', 'blockades',
  'outpost', 'seventh-rank', 'open-file', 'offers-trade', 'checks', 'king-active', 'opens-line', 'clears-castling', 'backs-up', 'luft', 'gains-space', 'more-squares', 'all-protected',
];
const BAD_ORDER: IdeaKind[] = ['blocks-centre-pawn', 'king-walk', 'early-queen', 'moves-twice'];

function ideaVars(i: Idea): Record<string, string> {
  const v: Record<string, string> = {};
  if (i.piece) {
    v.role = PIECE[i.piece.role];
    v.sq = i.piece.square;
    v.file = i.piece.square[0]!;
  }
  if (i.target) {
    v.target = PIECE[i.target.role];
    v.tsq = i.target.square;
    if (i.kind === 'blocks-centre-pawn') v.file = i.target.square[0]!;
  }
  if (i.wing) v.wing = i.wing;
  if (i.kind === 'open-file') v.open = i.half ? 'half-open' : 'open';
  if (i.kind === 'seventh-rank') v.rank = i.piece?.square[1] === '7' ? 'seventh' : 'second';
  if (i.kind === 'gains-space' && i.piece) v.area = i.piece.square[0]! <= 'c' ? 'queenside' : i.piece.square[0]! >= 'f' ? 'kingside' : 'middle';
  if (i.kind === 'trades' && i.piece && i.target) {
    v.trade = i.piece.role === i.target.role ? `${PIECE[i.piece.role]}s` : `the ${PIECE[i.piece.role]} for the ${PIECE[i.target.role]}`;
  }
  return v;
}

function ideaClause(i: Idea, c: Ctx): string {
  const table = IDEA[i.kind];
  let pool = table[c.persona] ?? table.default!;
  // An existing passer moving on is not "created".
  if (i.kind === 'passed-pawn' && i.fresh === false) pool = pool.filter((p) => !p.includes('create'));
  if (!pool.length) pool = table.default!.filter((p) => !(i.kind === 'passed-pawn' && i.fresh === false && p.includes('create')));
  return fill(pick(pool, c.seed), c, ideaVars(i));
}

/** Motif verb phrases are third person ("forks …"); make the first verb agree with "you". */
function motifFor(m: Motif, c: Ctx): string | undefined {
  const p = motifPhrase(m);
  if (!p) return undefined;
  if (c.persp !== 'you') return `${fill('{S}', c)} ${p}`;
  const [first, ...rest] = p.split(' ');
  const base = first!.endsWith('es') && /(sh|ch|x|ss)es$/.test(first!) ? first!.slice(0, -2) : first!.replace(/s$/, '');
  return `You ${[base, ...rest].join(' ')}`;
}

const PIECE_ON = (p: PieceRef) => `the ${PIECE[p.role]} on ${p.square}`;
/** "the d-pawn" or "the knight": a piece named by where it stood. */
const MOVED = (p: PieceRef) => (p.role === 'pawn' ? `the ${p.square[0]}-pawn` : `the ${PIECE[p.role]}`);
const WINS = (net: number, wins?: PieceRef, forRole?: Role, later?: boolean) =>
  wins ? `${later ? 'leads to winning' : 'wins'} ${PIECE_ON(wins)}${forRole ? ` for the ${PIECE[forRole]}` : ''}` : net === 1 ? 'wins a pawn' : net === 2 ? 'wins at least a pawn' : 'wins material';
const withCheck = (san: string, forRole?: Role) => `${san} wins it${forRole ? ` for the ${PIECE[forRole]}` : ''}${san.endsWith('+') ? ' with check' : ''}`;

function list(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/** What the better move does that the one played didn't. */
function betterIdeas(f: ExplainFacts): string[] {
  const also = (i: Idea) => (f.ideas ?? []).some((x) => x.kind === i.kind && x.target?.square === i.target?.square && x.wing === i.wing);
  return whichClauses((f.bestIdeas ?? []).filter((i) => !also(i)));
}

/** What the best move does, as a clause after its name (", which wins the rook on f2"); '' when nothing can be said. */
function betterClause(f: ExplainFacts, about?: PieceRef): string {
  const mate = f.missedMateIn ?? f.fasterMateIn;
  if (mate) return `, with mate in ${mate}`;
  const m = primaryMotif(f.motifsMissed);
  const phrase = m ? motifPhrase(m) : undefined;
  if (phrase) return `, which ${phrase}`;
  const d = f.betterDoes;
  if (d?.kind === 'protects' && d.piece) return about && about.square === d.piece.square ? ', which protects it' : `, which protects ${PIECE_ON(d.piece)}`;
  if (d?.kind === 'moves' && d.piece) return `, which moves the ${PIECE[d.piece.role]} to safety`;
  if (d?.kind === 'covers' && d.square) return `, which covers ${d.square}`;
  if (f.trapped?.missed) return `, which traps ${PIECE_ON(f.trapped.piece)}`;
  if (f.missedWin) return `, which ${WINS(f.missedWin.net, f.missedWin.wins, f.missedWin.winsFor, f.missedWin.winsLater)}`;
  const castles = f.bestIdeas?.find((i) => i.kind === 'castles');
  if (castles?.wing) return `, castling ${castles.wing}side`;
  const does = betterIdeas(f);
  return does.length ? `, which ${does.join(' and ')}` : '';
}

/** " Better was c6, which protects it." */
function better(f: ExplainFacts, about?: PieceRef): string {
  return f.bestSan && !f.bestShown ? ` Better was ${f.bestSan}${betterClause(f, about)}.` : '';
}

/** " Better was Rg3, which avoids it." */
function escapesMate(f: ExplainFacts): string {
  if (!f.bestSan || !f.avoidsMate) return better(f);
  const concrete = primaryMotif(f.motifsMissed) || f.missedWin ? betterClause(f).replace(/^, which /, ' and ') : '';
  return ` Better was ${f.bestSan}, which avoids it${concrete.startsWith(' and ') ? concrete : ''}.`;
}

/** What the best move would have done, for a sentence that leads with it ("Ke3 attacks the rook on f2, and nothing defends it"). */
function missedWhat(f: ExplainFacts): string | undefined {
  const m = primaryMotif(f.motifsMissed);
  const phrase = m ? motifPhrase(m) : undefined;
  if (phrase) return phrase;
  if (f.trapped?.missed) return `traps ${PIECE_ON(f.trapped.piece)}`;
  const w = f.missedWin;
  if (w?.attacks) return `attacks ${PIECE_ON(w.attacks.piece)}${w.attacks.undefended ? ', and nothing defends it' : ''}`;
  if (w) return WINS(w.net, w.wins, w.winsFor, w.winsLater);
  return undefined;
}

/** The exact result a move keeps, when the tablebase knows it. */
function keptResult(f: ExplainFacts): 'win' | 'draw' | 'loss' | undefined {
  if (!f.tablebase || f.draws) return undefined;
  const before = outcomeRank(f.tablebase.before);
  const after = outcomeRank(f.tablebase.after);
  return before >= 0 && after >= before ? (['loss', 'draw', 'win'] as const)[after] : undefined;
}

/** Endgame errors the tablebase confirms: "turns a win into a draw". */
function tablebaseSentence(f: ExplainFacts): string {
  const tb = f.tablebase;
  if (!tb) return '';
  const b = outcomeRank(tb.before);
  const a = outcomeRank(tb.after);
  if (b < 0 || a < 0 || a >= b) return '';
  const word = (r: number) => (r === 2 ? 'win' : r === 1 ? 'draw' : 'loss');
  return ` The tablebase confirms this turns a ${word(b)} into a ${word(a)}.`;
}

function onlyMove(f: ExplainFacts): string {
  return f.onlyMoveGap !== undefined
    ? sentence(`the only move that holds; anything else gives up about ${f.onlyMoveGap} percentage points of winning chances`)
    : sentence('the only move that holds');
}

function goodMove(c: Ctx): string {
  const { f } = c;
  const exact = f.bestSan && keptResult(f);
  if (exact) return `The tablebase confirms this is still ${exact === 'win' ? 'a win' : 'a draw'}.`;
  const v = (pool: Phrases) => fill(pick(pool[c.persona] ?? pool.default!, c.seed), c);
  switch (f.cls) {
    case 'best':
      // Another move can be Best too, when it is as good as the engine's own choice.
      if (f.bestSan) return sentence(`just as strong as ${f.bestSan}, the engine's choice`);
      return sentence(v({ default: ["that's the engine's top move", 'the engine agrees with this one'], strict: ["the engine's first choice"], commentator: ['exactly what the engine wanted'] }));
    case 'excellent':
      return f.bestSan ? sentence(`almost as strong as ${f.bestSan}`) : sentence(v({ default: ['the evaluation holds steady'] }));
    case 'good':
      return f.bestSan ? sentence(`playable, though ${f.bestSan} was more precise`) : sentence('the position stays balanced');
    case 'book':
      return f.openingName ? sentence(`this is the ${f.openingName}`) : sentence(v({ default: ['{S} {v:follow} opening theory'] }));
    case 'forced':
      return 'It was the only legal move.';
    case 'great':
      return onlyMove(f);
    default:
      return sentence(v({ default: ['{S} {v:find} the hard move'] }));
  }
}

/** How a move that ends the game in a draw does so. */
const DRAWS: Record<NonNullable<ExplainFacts['draws']>, string> = {
  repetition: 'This brings the same position up for the third time, so the game is a draw.',
  'fifty-moves': 'This is the fiftieth move in a row without a capture or a pawn move, so the game is a draw.',
  stalemate: 'This is stalemate: there is no legal move left and no check, so the game is a draw.',
  insufficient: 'Neither side has enough left on the board to win, so the game is a draw.',
};

/** Does a motif the reply carries out explain the error? Material it wins, a mate, or an absolute pin of a more valuable piece. */
function decisive(m: Motif): boolean {
  if (m.kind === 'mate' || m.kind === 'mate-threat' || (m.gain ?? 0) >= 2) return true;
  if (m.kind !== 'pin' || !m.by || m.targets[1]?.role !== 'king') return false;
  return PIECE_VALUE[m.targets[0]!.role] >= PIECE_VALUE[m.by.role] + 2;
}

/**
 * Why an error was an error: one concrete reason from the facts, then the
 * better move and what it does. Never the evaluation on its own: when nothing
 * concrete is won, lost or threatened, it says the move is positional and
 * gives the engine's plan.
 */
function errorCore(c: Ctx): string {
  const { f } = c;
  // A missed chance after the opponent's error: what the chance was, else what this move does wrong.
  if (f.cls === 'miss' && f.miss && f.bestSan) {
    const what = missedWhat(f);
    if (what) return `After ${f.miss.opponentSan}, ${f.bestSan} ${what}.`;
    const own = concreteReason(c);
    if (own) return own;
    if (f.outlook || f.plan || betterIdeas(f).length) return noConcreteReason(c);
    return `After ${f.miss.opponentSan}, ${f.bestSan} would have taken advantage.`;
  }
  return concreteReason(c) ?? noConcreteReason(c);
}

/** What the move brings about for the other side, a few moves on. Never names them: the text is about the mover. */
const GIVES: Partial<Record<PointKind, string>> = {
  king: '{P} king ends up in more danger',
  'passed-pawn': 'the other side ends up with a passed pawn',
  room: '{P} pieces end up with less room',
  isolated: '{s} {v:end} up with a pawn that no other pawn can protect',
  doubled: '{s} {v:end} up with doubled pawns',
  outpost: "a knight settles where no pawn can chase it away",
  'open-file': "the other side's rook gets an open file",
  seventh: 'a rook gets in among {P} pawns',
  'bishop-pair': 'the other side ends up as the only one with both bishops',
  centre: 'the other side gets more of the middle',
  'king-active': 'the other king gets to the middle first',
};
/** What the better move would have brought about for the mover. */
const MISSES: Partial<Record<PointKind, string>> = {
  king: 'the other king ends up in more danger',
  'passed-pawn': '{s} {v:get} a passed pawn',
  room: '{P} pieces get more room',
  isolated: 'the other side is left with a pawn that no other pawn can protect',
  doubled: 'the other side is left with doubled pawns',
  outpost: '{P} knight settles where no pawn can chase it away',
  'open-file': '{P} rook gets an open file',
  seventh: '{P} rook gets in among the pawns',
  'bishop-pair': '{s} {v:end} up as the only one with both bishops',
  centre: '{s} {v:get} more of the middle',
  'king-active': '{P} king gets to the middle first',
};

/** The engine's plan, a drawback of the move, or (rarely) just the engine's line. */
function noConcreteReason(c: Ctx): string {
  const { f } = c;
  const bad = BAD_ORDER.map((kind) => (f.ideas ?? []).find((i) => i.kind === kind)).find(Boolean);
  // A drawback like "moves the same piece twice" explains an inaccuracy, not a mistake or blunder.
  if (bad && (f.cls === 'inaccuracy' || !f.plan)) return sentence(ideaClause(bad, c)) + better(f);
  const calm = f.planQuiet ? 'No piece is lost right away' : undefined;
  const o = f.outlook;
  const gives = o?.gives ? GIVES[o.kind] : undefined;
  // Right about nine times in ten when searched much deeper, so it is said as a likelihood.
  if (gives) return `${calm ? `${calm}, but if` : 'If'} both sides play well from here, most likely ${fill(gives, c)}.${better(f)}`;
  const misses = o && !o.gives ? MISSES[o.kind] : undefined;
  if (misses && f.bestSan) return `${calm ? `${calm}, but after` : 'After'} ${f.bestSan}, if both sides play well, most likely ${fill(misses, c)}. After ${f.moveSan}, probably not.`;
  // "It gives the bishop more squares" is no reason for a mistake.
  const does = whichClauses((f.bestIdeas ?? []).filter((x) => !FILLER.has(x.kind) && !(f.ideas ?? []).some((y) => y.kind === x.kind && y.target?.square === x.target?.square)));
  if (does.length && f.bestSan) return calm ? `${calm}, but ${f.bestSan} does more: it ${does.join(' and ')}.` : `${f.bestSan} was better: it ${does.join(' and ')}.`;
  if (f.plan) return `${calm ?? 'Both moves come out the same in material'}: this one is about where the pieces go. The engine's plan was ${f.plan[0]}, then ${list(f.plan.slice(1))}.`;
  if (f.bestSan && f.bestLineSan.length > 1) return `The engine prefers ${f.bestSan}${betterClause(f)}, with the line ${f.bestLineSan.slice(0, 5).join(' ')}.`;
  return f.bestSan ? `The engine prefers ${f.bestSan}${betterClause(f)}.` : 'The engine prefers another move here.';
}

/** Taking something and losing more for it. */
function badTrade(c: Ctx, reply: string, lost: PieceRef): string {
  const { f } = c;
  const took = PIECE[f.took!];
  const landed = /([a-h][1-8])(?:=[QRBN])?[+#]?$/.exec(f.moveSan)?.[1];
  const back = landed === lost.square && reply.includes(`x${landed}`);
  return `${fill('{S} {v:take}', c)} the ${took}, but ${reply} ${back ? `takes back, and a ${PIECE[lost.role]} is worth more than a ${took}` : `wins the ${PIECE[lost.role]} for it`}.${better(f)}`;
}

/** The first concrete reason that applies: material, a tactic, a threat, the king. */
function concreteReason(c: Ctx): string | undefined {
  const { f } = c;
  const reply = f.replyLineSan[0];
  const pawnOrMore = (n?: number) => (n ?? 0) >= 1;

  if (f.lostEitherWay && reply && (f.loses || f.materialLost)) {
    const what = f.loses ? PIECE_ON(f.loses) : 'material';
    return `After this, ${reply} wins ${what}, but material was going to be lost either way.${better(f)}`;
  }

  // The better move wins more than this one loses: that's the story.
  const lost = Math.max(f.materialLost ?? 0, f.lineLoss?.net ?? 0, f.loose ? PIECE_VALUE[f.loose.piece.role] : 0, f.ignoredThreat ? PIECE_VALUE[f.ignoredThreat.piece.role] : 0);
  const what = missedWhat(f);
  const missedGain = Math.max(f.missedWin?.net ?? 0, primaryMotif(f.motifsMissed)?.gain ?? 0);
  if (missedGain >= 2 && missedGain > lost && f.bestSan && what) return `This misses ${f.bestSan}, which ${what}.`;

  const t = f.ignoredThreat;
  if (t) {
    const head = t.bySan
      ? t.direct
        ? `${t.bySan} attacked ${PIECE_ON(t.piece)}`
        : `After ${t.bySan}, ${PIECE_ON(t.piece)} was under attack`
      : `${cap(PIECE_ON(t.piece))} was already under attack`;
    return `${head}, and ${f.moveSan} doesn't deal with it: ${withCheck(t.replySan, t.forRole)}.${better(f, t.piece)}`;
  }

  const o = f.opensLine;
  if (o?.pinned) return `Moving ${MOVED(o.moved)} opens the ${o.line} to ${fill('{P}', c)} king, and ${o.replySan} pins the ${PIECE[o.pinned.role]} to it.${better(f)}`;

  const l = f.loose;
  if (l) {
    if (l.cause === 'moved' && f.took && PIECE_VALUE[f.took] < PIECE_VALUE[l.piece.role]) return badTrade(c, l.replySan, l.piece);
    const head =
      l.cause === 'moved'
        ? `This puts the ${PIECE[l.piece.role]} on ${l.piece.square}, where ${l.replySan} wins it${l.forRole ? ` for the ${PIECE[l.forRole]}` : ''}`
        : l.cause === 'defender'
          ? `This takes a defender away from ${PIECE_ON(l.piece)}, and ${withCheck(l.replySan, l.forRole)}`
          : `After this, ${PIECE_ON(l.piece)} is no longer safe, and ${withCheck(l.replySan, l.forRole)}`;
    return `${head}.${better(f, l.piece)}`;
  }

  const tr = f.trapped;
  if (tr && !tr.missed) return `After this, ${tr.bySan} traps ${PIECE_ON(tr.piece)}: it is attacked and has no safe square.${better(f, tr.piece)}`;

  // A real tactic (fork, pin, skewer…) says more than the piece it wins.
  const tactic = primaryMotif(f.threats.filter(decisive));
  const tp = tactic && motifPhrase(tactic);
  if (tp && reply && tactic.kind !== 'hanging') return `This allows ${reply}, which ${tp}.${better(f)}`;
  const won = tactic?.kind === 'hanging' ? tactic.targets[0] : undefined;
  if (won && reply && f.took && PIECE_VALUE[f.took] < PIECE_VALUE[won.role]) return badTrade(c, reply, won);

  if (f.loses && reply && f.took && PIECE_VALUE[f.took] < PIECE_VALUE[f.loses.role]) return badTrade(c, reply, f.loses);
  if (f.loses && reply) return `This lets ${reply} win ${PIECE_ON(f.loses)}.${better(f)}`;
  if (tp && reply) return `This allows ${reply}, which ${tp}.${better(f)}`;

  // A threat worth more than the pawn the line wins leads.
  const th = f.threat;
  const ll = f.lineLoss;
  const threatFirst = th?.lineSan[0] && (th.mateIn || (th.gain ?? 0) > (ll?.net ?? 0)) && !(f.materialLost && f.materialLost >= 2);
  const threatText = () => {
    if (!th?.lineSan[0]) return undefined;
    if (th.mateIn) return `After ${th.replySan}, the threat is mate, starting with ${th.lineSan[0]}.${better(f)}`;
    return `After ${th.replySan}, the threat is ${th.lineSan[0]}, which ${threatDoes(th)}.${better(f)}`;
  };
  if (threatFirst) return threatText();

  if (o?.check && ll) return `Moving ${MOVED(o.moved)} opens the ${o.line} to ${fill('{P}', c)} king: ${ll.lineSan.join(' ')} ${WINS(ll.net)}.${better(f)}`;
  if (ll && pawnOrMore(ll.net)) return `After this, ${ll.lineSan.join(' ')} ${WINS(ll.net)}.${better(f)}`;
  if (f.materialLost && reply) return `After this, ${reply} ${WINS(f.materialLost)}.${better(f)}`;
  const tt = threatText();
  if (tt) return tt;

  if (f.missedWin && f.bestSan && what) return `This misses ${f.bestSan}, which ${what}.`;

  const k = f.kingCover;
  if (k) return `Pushing the ${k.pawnFile}-pawn loosens ${fill('{P}', c)} king's cover, and ${k.landingSan} ${k.check ? 'gives check' : 'lands next to the king'}.${better(f)}`;
  return undefined;
}

function core(c: Ctx): string {
  return ownReason(c) ?? goodMove(c);
}

/** Something particular to this move, or undefined when only its grade is left to say. */
function ownReason(c: Ctx): string | undefined {
  const { f } = c;
  const reply = f.replyLineSan[0];
  const err = ERROR.has(f.cls);

  // 1. Mates.
  if (f.matesIn === 0) {
    const backRank = f.motifsPlayed.some((m) => m.kind === 'back-rank-mate');
    return sentence(fill(backRank ? '{S} {v:deliver} a back-rank mate' : '{S} {v:deliver} checkmate', c));
  }
  if (f.draws) return `${DRAWS[f.draws]}${err ? better(f) : ''}`;
  if (f.fasterMateIn && f.playedMateIn && f.bestSan) {
    return `${f.bestSan} was mate in ${f.fasterMateIn}; this still mates, but in ${f.playedMateIn}.`;
  }
  if (f.missedMateIn && f.bestSan) return `This misses mate in ${f.missedMateIn} with ${f.bestSan}.`;
  if (!err && keptResult(f) === 'loss') return 'The tablebase confirms this was already lost, whatever was played.';
  if (f.allowsMateIn && reply && f.matedAnyway) return `Mate in ${f.allowsMateIn} follows, starting with ${reply}, but mate was coming whatever was played.`;
  if (f.allowsMateIn && reply) return `This allows mate in ${f.allowsMateIn}, starting with ${reply}.${escapesMate(f)}`;
  if (err) return errorCore(c);

  const threat = f.motifsPlayed.find((m) => m.kind === 'mate-threat');
  if (threat) {
    const p = motifFor(threat, c);
    if (p) return sentence(p);
  }

  // A great move is great because nothing else holds: say that first.
  if (f.cls === 'great') {
    const m = primaryMotif(f.motifsPlayed.filter((x) => x.kind !== 'mate-threat'));
    const p = m && motifFor(m, c);
    return p ? `${onlyMove(f)} ${sentence(p)}` : onlyMove(f);
  }

  // 2. Material.
  if (f.cls === 'brilliant' && f.sacrifice) {
    return sentence(fill(`{S} {v:sacrifice} the ${PIECE[f.sacrifice.role]} on ${f.sacrifice.square}, and the engine backs it`, c));
  }
  if (f.lostEitherWay && reply && (f.loses || f.materialLost)) {
    const what = f.loses ? PIECE_ON(f.loses) : 'material';
    const tail = f.bestSan ? ` ${f.bestSan} was only slightly better.` : '';
    return `After this, ${reply} wins ${what}, but material was going to be lost either way.${tail}`;
  }

  // 3. Tactics the move plays.
  const m = primaryMotif(f.motifsPlayed.filter((x) => x.kind !== 'mate-threat'));
  const p = m && motifFor(m, c);
  if (p) return sentence(p);

  // 4. Everyday ideas: the main good idea, and one drawback.
  const ideas = f.ideas ?? [];
  const goods = GOOD_ORDER.map((k) => ideas.find((i) => i.kind === k)).filter((i): i is Idea => !!i);
  const good = goods[0];
  const bad = BAD_ORDER.map((k) => ideas.find((i) => i.kind === k)).find(Boolean);
  if (good && bad && !FILLER.has(good.kind)) return sentence(`${ideaClause(good, c)}, but ${ideaClause(bad, c)}`);
  if (bad) return sentence(ideaClause(bad, c));
  if (good) {
    // A second thing the move does, when it is about something else.
    const more = goods.slice(1).find((i) => !FILLER.has(i.kind) && i.kind !== 'checks' && WHICH[i.kind] && i.target?.square !== good.target?.square);
    const second = more && whichClauses([more], 1)[0];
    return sentence(second && !FILLER.has(good.kind) ? `${ideaClause(good, c)}. It also ${second}` : ideaClause(good, c));
  }
  return undefined;
}

/** What a threat does: "wins the rook on f2", "forks the king and queen". */
const threatDoes = (t: Omit<ThreatFact, 'replySan'>) => (t.motif && motifPhrase(t.motif)) ?? WINS(t.gain ?? 2, t.wins, t.winsFor);

/**
 * The explanation on the analysis board, where a move may come from anywhere
 * and be nobody's: what it does first, then the threat it answers.
 */
export function composeFreeMove(f: ExplainFacts, o: { answers?: Omit<ThreatFact, 'replySan'>; drawn?: 'stalemate' | 'insufficient'; takesBack?: string } = {}): string {
  const c: Ctx = { f, persp: 'neutral', persona: 'warm', seed: f.ply };
  if (o.drawn) {
    const why = o.drawn === 'stalemate' ? `This is stalemate: ${f.side === 'White' ? 'Black' : 'White'} has no legal move, so the game is drawn.` : 'The game is drawn: neither side has enough left to mate.';
    return why + (ERROR.has(f.cls) ? better(f) : '');
  }
  const out: string[] = [];
  const own = ownReason(c);
  if (own) out.push(own);
  else if (f.took) out.push(o.takesBack ? `${f.side} takes back on ${o.takesBack}.` : `${f.side} takes the ${PIECE[f.took]}.`);
  const t = o.answers;
  if (t?.lineSan[0]) {
    const what = t.mateIn === 1 ? `mate with ${t.lineSan[0]}` : t.mateIn ? `${t.lineSan[0]}, with mate in ${t.mateIn}` : `${t.lineSan[0]}, which ${threatDoes(t)}`;
    out.push(`It ${out.length ? 'also ' : ''}answers the threat of ${what}.`);
  }
  // Side by side, the comparison ranks the moves; a grade from another search could contradict it.
  if (!own && f.bestSan && !f.bestShown) out.push(goodMove(c));
  if (!out.length) out.push(f.cls === 'forced' ? goodMove(c) : `No single threat or tactic stands out.${f.bestShown ? '' : ' The lines below show how play continues.'}`);
  return out.join(' ') + (TABLEBASE_CLASSES.has(f.cls) ? tablebaseSentence(f) : '');
}

/** A sentence that only compares the move with the engine's, which a close call says better. */
const PRECISE = /^(?:Playable, though|Almost as strong as)/;

const TABLEBASE_CLASSES = new Set<MoveClass>(['inaccuracy', 'mistake', 'blunder']);

/** "About 7 in 10 players at your level find a good move here." */
export function peersLine(p: Peers, perspective: Perspective): string {
  const whose = perspective === 'you' ? 'your' : perspective === 'opponent' ? 'their' : 'this';
  const n = Math.round(p.share * 10);
  const verb = `at ${whose} level find a good move here.`;
  if (p.atLeast) return n >= 5 ? `Most players ${verb}` : '';
  if (p.share < 0.05) return `Hardly any players ${verb}`;
  if (p.share < 0.15) return `About 1 in 10 players ${verb}`;
  return n >= 10 ? `Nearly all players ${verb}` : `About ${n} in 10 players ${verb}`;
}

/** "exd5 was stronger. It wins a pawn." */
function stronger(f: ExplainFacts): string {
  const why = betterClause(f);
  if (why.startsWith(', which ')) return `${f.bestSan} was stronger. It ${why.slice(8)}.`;
  return `${f.bestSan} was stronger${why}.`;
}

/** The quiet second line. It never repeats a better move the sentence has already named. */
function noteFor(f: ExplainFacts, sentence: string, perspective: Perspective): string | undefined {
  const peers = f.peers ? peersLine(f.peers, perspective) : '';
  const named = !!f.bestSan && sentence.includes(f.bestSan);
  switch (f.group) {
    case 'finer':
      // How many find it is worth saying when it lets the player off.
      return [f.bestSan && !named ? `Finer point: ${stronger(f)}` : '', f.was && f.peers && !f.peers.atLeast && f.peers.share < 0.5 ? peers : ''].filter(Boolean).join(' ') || undefined;
    case 'habit':
      return `Worth seeing: ${f.bestSan && !named ? `${f.bestSan} was there. The` : 'the'} game was won anyway, but it's a good habit to look for.`;
    case 'credit':
      return peers ? `A good find. ${peers.replace(/^About/, 'Only about')}` : undefined;
    case 'work':
      return peers || undefined;
    default:
      return undefined;
  }
}

/** A finer point or a good find on one line, for a list of them. */
export function levelLine(f: ExplainFacts, perspective: Perspective): string {
  if (f.group !== 'credit' && f.bestSan) return f.closeCall ? `${f.bestSan} may be a little better.` : stronger(f);
  return composeBubble(f, { perspective }).sentence;
}

/** "a5 is a mistake": all there is to say until the explanation has been checked. */
export const verdictOf = (san: string, cls: MoveClass): string => `${san} is ${HEADLINE[cls]}`;

export function composeBubble(f: ExplainFacts, o: BubbleOptions): Bubble {
  const c: Ctx = { f, persp: o.perspective, persona: o.persona ?? 'warm', seed: f.ply };
  const text = o.lastBook && f.cls === 'book' && f.openingName ? `This is the ${f.openingName}. The game leaves theory after this move.` : core(c);
  const close = f.closeCall && f.bestSan && (PRECISE.test(text) || !text.includes(f.bestSan)) ? ` It's a close call: ${f.bestSan} may be a little better.` : '';
  const tb = TABLEBASE_CLASSES.has(f.cls) && !f.draws ? tablebaseSentence(f) : '';
  const sentence = ((close && PRECISE.test(text) ? '' : text) + close + tb).trim();
  const note = noteFor(f, sentence, o.perspective);
  const tip = o.perspective === 'you' ? tipFor(f) : undefined;
  return { headline: verdictOf(f.moveSan, f.cls), evalText: f.evalAfter, sentence, ...(note ? { note } : {}), ...(tip ? { tip: TIPS[tip] } : {}) };
}

/**
 * The explanation as one line of text, for places without a headline of their
 * own (PGN comments, the coach's input): "Nf3 is a blunder. This allows …".
 * Written from neither side's point of view.
 */
export function explainText(f: ExplainFacts, o: Omit<BubbleOptions, 'perspective'> = {}): string {
  const b = composeBubble(f, { ...o, perspective: 'neutral' });
  return `${b.headline}. ${b.sentence}`;
}

/** The finer points and good finds of a game, for a PGN's comments. */
export function explainNotes(facts: readonly ExplainFacts[]): (string | undefined)[] {
  return facts.map((f) => (f.group && f.group !== 'work' ? composeBubble(f, { perspective: 'neutral' }).note : undefined));
}

/** explainText for every ply of a game; the last book move names the opening. */
export function explainTexts(facts: readonly ExplainFacts[], lastBookPly?: number): string[] {
  return facts.map((f, i) => explainText(f, { lastBook: lastBookPly === i }));
}
