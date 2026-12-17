import type { Color } from '@shared/types';
import {
  CLASS_TERMS,
  NEGATIVE_WORDS,
  NUMBER_RE,
  PIECE_WORDS,
  POSITIVE_WORDS,
  SAN_RE,
  TERM_PATTERNS,
  addSan,
  normaliseNumber,
  stripSan,
  vocabulary,
  type ValidationResult,
  type Vocabulary,
} from '../explain/validate';
import type { Phase } from '../phase/divider';
import { PRINCIPLES, type PrincipleId } from './principles';
import type { CoachFacts, CoachMoment, Side } from './facts';

/**
 * Validation for the LLM coach. Every story sentence names the fact it is
 * about (`ref`) and is checked against that fact alone; every moment comment
 * is checked against its move's facts. On top of the move-explanation rules
 * (moves, squares, pieces, numbers, class words, tactical terms), coach text
 * must also:
 * - write numbered moves with the right number and side ("14...Rf8");
 * - only claim a side is winning/better/losing where the evaluation agrees;
 * - only state a result or how the game ended as it happened;
 * - only name a game phase the fact belongs to;
 * - name the mover when it pins a class word on a side;
 * - use principle vocabulary only for principles triggered by the facts.
 */

export interface StorySentence {
  ref: string;
  text: string;
}

export interface MomentComment {
  ply: number;
  text: string;
  principle?: string;
}

interface Ctx {
  vocab: Vocabulary;
  numbered: Set<string>;
  classWords: Set<string>;
  phases: Set<Phase>;
  /** White-view centipawn evaluations this text may describe. */
  cps: number[];
  mover?: Side;
}

export const STORY_MAX_SENTENCES = 5;
export const STORY_MAX_LENGTH = 700;
const SENTENCE_MAX = 240;
const COMMENT_MAX = 300;

const COACH_TERMS: [string, RegExp][] = [
  ['activity', /\bactiv(e|ity|ate|ated|ating)\b/i],
  ['space', /\bspace\b/i],
  ['pawn structure', /\bpawn structure\b/i],
  ['open position', /\bopen(s|ed|ing)? (up )?(the )?(position|lines?|game|files?)\b/i],
];
const PHASE_RE = /\b(opening|middlegame|middle game|endgame|end game)\b/gi;
const POS_CLAIM = /\b(winning|better|ahead|on top|in control|the upper hand|an advantage|the advantage|dominat\w+|crushing)\b/gi;
const NEG_CLAIM = /\b(losing|worse|behind|in trouble|struggling|lost position|on the back foot)\b/gi;
// Only game results: "won the queen" is not a result.
const RESULT_CLAIM = /\b(won|wins|lost|loses)\b(?=\s*(?:[.,;]|$|the game\b|by\b|on time\b|in \d+ moves\b))|\b(drew|drawn)\b/gi;
const ENDING: [RegExp, string][] = [
  [/\bcheckmat\w*\b|\bmated\b/i, 'checkmate'],
  [/\bresign\w*\b/i, 'resignation'],
  [/\bon time\b|\bflag\w*\b|\btimeout\b|\bran out of time\b/i, 'time'],
  [/\babandon\w*\b/i, 'abandon'],
  [/\brepetition\b/i, 'repetition'],
  [/\bstalemate\b/i, 'stalemate'],
  [/\bagreement\b|\bagreed\b/i, 'agreement'],
];
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const WORD_ALT = NUMBER_WORDS.join('|');
// Counts written as words where a number is a chess claim ("mate in three", "two pawns").
const COUNT_WORD_RE = new RegExp(`\\b(mate in|mates in|mating in) (${WORD_ALT})\\b|\\b(${WORD_ALT}) (moves?|pawns?|points?|percentage points?|pieces?)\\b`, 'gi');

const NUMBERED_RE = /(?<![\w.])(\d+)\s?(\.\.\.|…|\.)\s?((?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)[+#]?)/g;

const stripLabel = (l: string) => l.replace(/[+#!?]+$/, '');
const other = (s: Side): Side => (s === 'White' ? 'Black' : 'White');
const sideColor = (s: Side): Color => (s === 'White' ? 'w' : 'b');

function numberLine(n: number, color: Color, sans: readonly string[]): string[] {
  const out: string[] = [];
  let num = n;
  let c = color;
  for (const s of sans) {
    out.push(`${num}${c === 'w' ? '.' : '...'}${stripSan(s)}`);
    if (c === 'b') num++;
    c = c === 'w' ? 'b' : 'w';
  }
  return out;
}

function addPrincipleTerms(v: Vocabulary, ids: PrincipleId[]) {
  for (const id of ids) for (const t of PRINCIPLES[id].terms) v.terms.add(t);
}

function emptyVocab(): Vocabulary {
  return { sans: new Set(), squares: new Set(), pieces: new Set(), numbers: new Set(), classWords: new Set(['best']), terms: new Set() };
}

function momentCtx(f: CoachFacts, m: CoachMoment): Ctx {
  const vocab = vocabulary(m.facts);
  const color = sideColor(m.side);
  const n = m.facts.moveNumber;
  const numbered = new Set<string>([
    ...numberLine(n, color, [m.facts.moveSan]),
    ...numberLine(n, color, m.facts.bestLineSan),
    ...numberLine(color === 'w' ? n : n + 1, color === 'w' ? 'b' : 'w', m.facts.replyLineSan),
  ]);
  if (m.facts.miss) numbered.add(`${color === 'w' ? n - 1 : n}${color === 'w' ? '...' : '.'}${stripSan(m.facts.miss.opponentSan)}`);
  addPrincipleTerms(
    vocab,
    f.principles.filter((p) => p.side === m.side && p.plies.includes(m.ply)).map((p) => p.id),
  );
  // "Forced" describes a forced mate here, not the Forced class.
  if (vocab.terms.has('mate')) vocab.classWords.add('forced');
  return { vocab, numbered, classWords: vocab.classWords, phases: new Set([m.phase]), cps: [m.cpBefore, m.cpAfter], mover: m.side };
}

function openingCtx(f: CoachFacts): Ctx {
  const vocab = emptyVocab();
  const numbered = new Set<string>();
  if (f.opening?.leftBook) {
    numbered.add(stripLabel(f.opening.leftBook));
    addSan(vocab, f.opening.leftBook.replace(/^\d+\.+/, ''));
  }
  addPrincipleTerms(
    vocab,
    f.principles.filter((p) => p.id === 'develop-pieces' || p.id === 'early-queen' || p.id === 'castle-early').map((p) => p.id),
  );
  // Leaving "book" is the opening's own fact.
  vocab.classWords.add('book');
  return { vocab, numbered, classWords: vocab.classWords, phases: new Set(['opening']), cps: [] };
}

function resultCtx(f: CoachFacts): Ctx {
  const vocab = emptyVocab();
  const numbered = new Set<string>();
  if (f.lastMove) {
    numbered.add(stripLabel(f.lastMove));
    addSan(vocab, f.lastMove.replace(/^\d+\.+/, ''));
  }
  for (const a of [f.accuracy.white, f.accuracy.black]) {
    if (a === undefined) continue;
    vocab.numbers.add(String(a));
    vocab.numbers.add(String(Math.round(a)));
  }
  for (const r of [f.white.rating, f.black.rating]) if (r) vocab.numbers.add(String(r));
  const term = (f.termination ?? '').toLowerCase();
  if (term.includes('checkmate') || f.lastMove?.endsWith('#')) vocab.terms.add('mate');
  if (f.result === '1/2-1/2') vocab.terms.add('draw');
  if (term.includes('stalemate')) vocab.terms.add('stalemate');
  return { vocab, numbered, classWords: vocab.classWords, phases: new Set([f.finalPhase]), cps: [f.cpFinal] };
}

function ctxFor(f: CoachFacts, ref: string): Ctx | undefined {
  if (ref === 'opening') return f.opening ? openingCtx(f) : undefined;
  if (ref === 'result') return resultCtx(f);
  const m = /^moment:(\d+)$/.exec(ref);
  const moment = m ? f.moments.find((x) => x.ply === Number(m[1])) : undefined;
  return moment ? momentCtx(f, moment) : undefined;
}

/** Replace player names and "you" with side words so the side checks see them. */
function normaliseSides(text: string, f: CoachFacts): string {
  let t = text;
  const names: [string, Side][] = [
    [f.white.name, 'White'],
    [f.black.name, 'Black'],
  ];
  names.sort((a, b) => b[0].length - a[0].length);
  for (const [name, side] of names) if (name) t = t.split(name).join(side);
  if (f.you) {
    t = t.replace(/\byour\b/gi, `${f.you}'s`).replace(/\byou\b/gi, f.you);
  } else if (/\byou(r)?\b/i.test(t)) {
    return '\u0000';
  }
  if (f.opening?.name) t = t.split(f.opening.name).join('Openingname');
  return t;
}

function nearestSideBefore(t: string, idx: number): Side | undefined {
  const window = t.slice(Math.max(0, idx - 48), idx);
  const clause = window.split(/[,;:]|\bbut\b|\band\b|\bwhile\b/).pop() ?? '';
  const sides = [...clause.matchAll(/\b(White|Black)\b/g)];
  return sides.length ? (sides[sides.length - 1]![1] as Side) : undefined;
}

function check(text: string, ctx: Ctx, f: CoachFacts, max: number): ValidationResult {
  const raw = text.trim();
  if (!raw) return { ok: false, reason: 'empty' };
  if (raw.length > max) return { ok: false, reason: 'too long' };
  if (raw.includes('!')) return { ok: false, reason: 'exclamation mark' };
  const t0 = normaliseSides(raw, f);
  if (t0 === '\u0000') return { ok: false, reason: 'addresses "you" but the user’s side is unknown' };
  if (/[\n\r*_`<>[\]{}|]/.test(t0) || /#(?![−-]?\d)/.test(t0.replace(/([a-h1-8KQRBNO=]|O-O)#/g, '$1'))) return { ok: false, reason: 'formatting characters' };

  // Numbered moves must have the right number and side.
  let t = t0;
  for (const m of t0.matchAll(NUMBERED_RE)) {
    const key = `${m[1]}${m[2] === '.' ? '.' : '...'}${stripSan(m[3]!)}`;
    if (!ctx.numbered.has(key)) return { ok: false, reason: `unsupported numbered move ${m[0].trim()}` };
    t = t.replace(m[0], ` ${m[3]} `);
  }

  let rest = t;
  for (const m of t.matchAll(SAN_RE)) {
    const tok = stripSan(m[0]);
    if (/^[a-h][1-8]$/.test(tok)) {
      if (!ctx.vocab.squares.has(tok) && !ctx.vocab.sans.has(tok)) return { ok: false, reason: `unsupported square ${tok}` };
    } else if (!ctx.vocab.sans.has(tok)) return { ok: false, reason: `unsupported move ${tok}` };
    rest = rest.replace(m[0], ' ');
  }
  for (const m of rest.matchAll(NUMBER_RE)) {
    if (!ctx.vocab.numbers.has(normaliseNumber(m[0]))) return { ok: false, reason: `unsupported number ${m[0]}` };
  }
  for (const m of rest.matchAll(COUNT_WORD_RE)) {
    const word = (m[2] ?? m[3])!.toLowerCase();
    // "one move" and "a pawn" style phrases are idiom, not counts.
    if (word === 'one' && !m[1]) continue;
    const n = String(NUMBER_WORDS.indexOf(word));
    if (!ctx.vocab.numbers.has(n)) return { ok: false, reason: `unsupported number ${word}` };
  }

  const lower = t.toLowerCase();
  for (const m of lower.matchAll(/\b[a-z]+\b/g)) {
    const piece = PIECE_WORDS[m[0]];
    if (piece && !ctx.vocab.pieces.has(piece)) return { ok: false, reason: `unsupported piece ${m[0]}` };
  }
  const classScan = lower.replace(/\bforced mate\b/g, ' mate');
  let classUsed = false;
  for (const w of CLASS_TERMS) {
    if (!new RegExp(`\\b${w}\\b`, 'i').test(classScan)) continue;
    if (!ctx.classWords.has(w)) return { ok: false, reason: `contradicting class word ${w}` };
    if (w !== 'best' && w !== 'book' && w !== 'forced') classUsed = true;
  }
  for (const [term, re] of [...TERM_PATTERNS, ...COACH_TERMS]) {
    if (re.test(t) && !ctx.vocab.terms.has(term)) return { ok: false, reason: `unsupported term ${term}` };
  }
  for (const m of t.matchAll(PHASE_RE)) {
    const ph = m[1]!.toLowerCase().replace(' ', '') as Phase;
    if (!ctx.phases.has(ph)) return { ok: false, reason: `wrong phase ${m[1]}` };
  }

  // "X is winning / losing" must agree with an evaluation this text is about.
  for (const [re, sign] of [
    [POS_CLAIM, 1],
    [NEG_CLAIM, -1],
  ] as const) {
    for (const m of t.matchAll(re)) {
      const side = nearestSideBefore(t, m.index!);
      if (!side) continue;
      const ok = ctx.cps.some((cp) => sign * (side === 'White' ? cp : -cp) >= 70);
      if (!ok) return { ok: false, reason: `unsupported claim that ${side} is ${m[0]}` };
    }
  }
  // Results and endings must be what happened.
  for (const m of t.matchAll(RESULT_CLAIM)) {
    const side = nearestSideBefore(t, m.index!);
    const w = m[0].toLowerCase();
    if (w === 'drew' || w === 'drawn') {
      if (f.result !== '1/2-1/2') return { ok: false, reason: 'claims a draw' };
    } else if (side) {
      const winner = w.startsWith('w') ? side : other(side);
      if (f.winner !== winner) return { ok: false, reason: `claims ${winner} won` };
    }
  }
  const term = (f.termination ?? '').toLowerCase();
  for (const [re, needle] of ENDING) {
    if (!re.test(t)) continue;
    const mateOnBoard = needle === 'checkmate' && (ctx.vocab.terms.has('mate') || f.lastMove?.endsWith('#'));
    if (!term.includes(needle) && !mateOnBoard) return { ok: false, reason: `unsupported ending ${needle}` };
  }
  // A class word pinned on a side must name the side that played the move.
  if (classUsed && ctx.mover && /\b(White|Black)\b/.test(t) && !new RegExp(`\\b${ctx.mover}\\b`).test(t)) {
    return { ok: false, reason: 'class word attributed to the wrong side' };
  }
  return { ok: true };
}

export interface StoryVerdict {
  kept: StorySentence[];
  rejected: { ref: string; text: string; reason: string }[];
}

/** Check each story sentence against the fact it cites; keep only those that pass. */
export function validateStory(sentences: readonly StorySentence[], f: CoachFacts): StoryVerdict {
  const kept: StorySentence[] = [];
  const rejected: StoryVerdict['rejected'] = [];
  let total = 0;
  for (const s of sentences.slice(0, STORY_MAX_SENTENCES)) {
    const ctx = ctxFor(f, s.ref);
    if (!ctx) {
      rejected.push({ ...s, reason: `unknown ref ${s.ref}` });
      continue;
    }
    if (s.text.trim().split(/[.?](?:\s|$)/).filter((x) => x.trim()).length > 2) {
      rejected.push({ ...s, reason: 'more than two sentences for one ref' });
      continue;
    }
    const v = check(s.text, ctx, f, SENTENCE_MAX);
    if (!v.ok) {
      rejected.push({ ...s, reason: v.reason });
      continue;
    }
    total += s.text.trim().length + 1;
    if (total > STORY_MAX_LENGTH) {
      rejected.push({ ...s, reason: 'story too long' });
      continue;
    }
    kept.push({ ref: s.ref, text: s.text.trim() });
  }
  return { kept, rejected };
}

/** Check a key-moment comment against that move's facts and the principles triggered for it. */
export function validateMomentComment(c: MomentComment, f: CoachFacts): ValidationResult {
  const m = f.moments.find((x) => x.ply === c.ply);
  if (!m) return { ok: false, reason: 'not a key moment' };
  const ctx = momentCtx(f, m);
  if (c.principle) {
    const p = f.principles.find((x) => x.id === c.principle && x.side === m.side);
    if (!p) return { ok: false, reason: `principle ${c.principle} not triggered` };
    addPrincipleTerms(ctx.vocab, [p.id]);
  }
  if (!c.text.includes(stripSan(m.facts.moveSan))) return { ok: false, reason: 'does not mention the move' };
  if (c.text.split(/[.?](?:\s|$)/).filter((x) => x.trim()).length > 3) return { ok: false, reason: 'too many sentences' };
  const v = check(c.text, ctx, f, COMMENT_MAX);
  if (!v.ok) return v;
  // Tone must agree with the classification.
  const lower = normaliseSides(c.text, f).toLowerCase().replace(new RegExp(`\\b${m.classWord.toLowerCase()}\\b`, 'g'), ' ').replace(/\bbest\b/g, ' ');
  const isError = m.cls === 'inaccuracy' || m.cls === 'mistake' || m.cls === 'blunder' || m.cls === 'miss';
  const isGood = m.cls === 'brilliant' || m.cls === 'great' || m.cls === 'best' || m.cls === 'excellent';
  if (isError && POSITIVE_WORDS.test(lower)) return { ok: false, reason: 'praises an error' };
  if (isGood && NEGATIVE_WORDS.test(lower)) return { ok: false, reason: 'criticises a good move' };
  return { ok: true };
}

