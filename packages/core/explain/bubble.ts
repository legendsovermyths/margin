import type { MoveClass } from '../types';
import type { CoachPersona } from '../coach/prompt';
import type { Idea, IdeaKind } from '../ideas/ideas';
import type { Motif } from '../tactics/motifs';
import type { ExplainFacts } from './facts';
import { motifPhrase, PIECE, primaryMotif } from './phrases';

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
  if (/(s|sh|ch|x|z)$/.test(v)) return `${v}es`;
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
};

const GOOD_ORDER: IdeaKind[] = ['castles', 'develops', 'centre-pawn', 'attacks', 'defends', 'retreats', 'passed-pawn', 'king-active', 'trades'];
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

/** The better move, with what it would have done: its tactic, or its mate. */
function better(f: ExplainFacts): string {
  if (!f.bestSan) return '';
  const m = primaryMotif(f.motifsMissed);
  const phrase = m ? motifPhrase(m) : undefined;
  const ev = f.bestEval ? ` (${f.bestEval})` : '';
  if (phrase) return ` Better was ${f.bestSan}${ev}, which ${phrase}.`;
  const mate = f.missedMateIn ?? f.fasterMateIn;
  if (mate) return ` Better was ${f.bestSan}, with mate in ${mate}.`;
  return ` Better was ${f.bestSan}${ev}.`;
}

/** Endgame errors the tablebase confirms: "turns a win into a draw". */
function tablebaseSentence(f: ExplainFacts): string {
  const tb = f.tablebase;
  if (!tb) return '';
  const rank = (c: string) => (c === 'win' ? 2 : c === 'draw' || c === 'cursed-win' || c === 'blessed-loss' ? 1 : c === 'loss' ? 0 : -1);
  const b = rank(tb.before);
  const a = rank(tb.after);
  if (b < 0 || a < 0 || a >= b) return '';
  const word = (r: number) => (r === 2 ? 'win' : r === 1 ? 'draw' : 'loss');
  return ` The tablebase confirms this turns a ${word(b)} into a ${word(a)}.`;
}

function onlyMove(f: ExplainFacts): string {
  return f.onlyMoveGap !== undefined
    ? sentence(`the only move that holds; anything else gives up about ${f.onlyMoveGap} percentage points of winning chances`)
    : sentence('the only move that holds');
}

function fallback(c: Ctx): string {
  const { f } = c;
  const v = (pool: Phrases) => fill(pick(pool[c.persona] ?? pool.default!, c.seed), c);
  switch (f.cls) {
    case 'best':
      return sentence(v({ default: ["that's the engine's top move", 'the engine agrees with this one'], strict: ["the engine's first choice"], commentator: ['exactly what the engine wanted'] }));
    case 'excellent':
      return f.bestSan ? sentence(`almost as strong as ${f.bestSan} (${f.bestEval})`) : sentence(v({ default: ['the evaluation holds steady'] }));
    case 'good':
      return f.bestSan ? sentence(`playable, though ${f.bestSan} was more precise (${f.bestEval})`) : sentence('the position stays balanced');
    case 'book':
      return f.openingName ? sentence(`this is the ${f.openingName}`) : sentence(v({ default: ['{S} {v:follow} opening theory'] }));
    case 'forced':
      return 'It was the only legal move.';
    case 'great':
      return onlyMove(f);
    case 'brilliant':
      return sentence(v({ default: ['{S} {v:find} the hard move'] }));
    default:
      return `The evaluation goes from ${f.evalBefore} to ${f.evalAfter}.${better(f)}`;
  }
}

function core(c: Ctx): string {
  const { f } = c;
  const reply = f.replyLineSan[0];
  const err = ERROR.has(f.cls);

  // 1. Mates.
  if (f.matesIn === 0) {
    const backRank = f.motifsPlayed.some((m) => m.kind === 'back-rank-mate');
    return sentence(fill(backRank ? '{S} {v:deliver} a back-rank mate' : '{S} {v:deliver} checkmate', c));
  }
  if (f.fasterMateIn && f.playedMateIn && f.bestSan) {
    return `${f.bestSan} was mate in ${f.fasterMateIn}; this still mates, but in ${f.playedMateIn}.`;
  }
  if (f.missedMateIn && f.bestSan) return `This misses mate in ${f.missedMateIn} with ${f.bestSan}.`;
  if (f.allowsMateIn && reply) return `This allows mate in ${f.allowsMateIn}, starting with ${reply}.${better(f)}`;
  const threat = f.motifsPlayed.find((m) => m.kind === 'mate-threat');
  if (threat && !err) {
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
    const what = f.loses ? `the ${PIECE[f.loses.role]} on ${f.loses.square}` : 'material';
    const tail = err ? better(f) : f.bestSan ? ` ${f.bestSan} was only slightly better (${f.bestEval}).` : '';
    return `After this, ${reply} wins ${what}, but material was going to be lost either way.${tail}`;
  }
  if (f.loses && reply && f.took) return `${fill('{S} {v:take}', c)} the ${PIECE[f.took]}, but ${reply} wins the ${PIECE[f.loses.role]} for it.${better(f)}`;
  if (f.loses && reply) return `This lets ${reply} win the ${PIECE[f.loses.role]} on ${f.loses.square}.${better(f)}`;

  // 3. A missed chance.
  if (f.cls === 'miss' && f.miss && f.bestSan) {
    const m = primaryMotif(f.motifsMissed);
    const phrase = m ? motifPhrase(m) : undefined;
    const what = phrase ? `${f.bestSan}, which ${phrase},` : f.bestSan;
    return `After ${f.miss.opponentSan}, ${what} would have taken advantage (${f.bestEval}).`;
  }

  // 4. Tactics: played on good moves, allowed on errors.
  if (!err) {
    const m = primaryMotif(f.motifsPlayed.filter((x) => x.kind !== 'mate-threat'));
    const p = m && motifFor(m, c);
    if (p) return sentence(p);
  } else {
    const t = primaryMotif(f.threats.filter((m) => (m.gain ?? 0) >= 2 || m.kind === 'mate' || m.kind === 'mate-threat'));
    const p = t && motifPhrase(t);
    if (p && reply) return `This allows ${reply}, which ${p}.${better(f)}`;
    if (f.materialLost && reply) return `After this, ${reply} wins material.${better(f)}`;
  }

  // 5. Everyday ideas: the main good idea, and one drawback.
  const ideas = f.ideas ?? [];
  const good = GOOD_ORDER.map((k) => ideas.find((i) => i.kind === k)).find(Boolean);
  const bad = BAD_ORDER.map((k) => ideas.find((i) => i.kind === k)).find(Boolean);
  if (good && bad) return sentence(`${ideaClause(good, c)}, but ${ideaClause(bad, c)}`) + (err ? better(f) : '');
  if (bad) return sentence(ideaClause(bad, c)) + (err ? better(f) : '');
  if (good) {
    if (err) {
      // When the better move had a tactic, name it rather than just "stronger".
      if (f.bestSan && primaryMotif(f.motifsMissed)) return sentence(ideaClause(good, c)) + better(f);
      return f.bestSan ? sentence(`${ideaClause(good, c)}, but ${f.bestSan} was stronger (${f.bestEval})`) : sentence(ideaClause(good, c));
    }
    return sentence(ideaClause(good, c));
  }

  return fallback(c);
}

const TABLEBASE_CLASSES = new Set<MoveClass>(['inaccuracy', 'mistake', 'blunder']);

export function composeBubble(f: ExplainFacts, o: BubbleOptions): Bubble {
  const c: Ctx = { f, persp: o.perspective, persona: o.persona ?? 'warm', seed: f.ply };
  const text = o.lastBook && f.cls === 'book' && f.openingName ? `This is the ${f.openingName}. The game leaves theory after this move.` : core(c);
  const tb = TABLEBASE_CLASSES.has(f.cls) ? tablebaseSentence(f) : '';
  return { headline: `${f.moveSan} is ${HEADLINE[f.cls]}`, evalText: f.evalAfter, sentence: text + tb };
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

/** explainText for every ply of a game; the last book move names the opening. */
export function explainTexts(facts: readonly ExplainFacts[], lastBookPly?: number): string[] {
  return facts.map((f, i) => explainText(f, { lastBook: lastBookPly === i }));
}
