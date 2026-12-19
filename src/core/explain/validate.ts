import type { ExplainFacts } from './facts';
import { CLASS_WORD } from './facts';
import type { Motif } from '../tactics/motifs';
import type { Idea } from '../ideas/ideas';

/**
 * Validates text meant to explain a move against the facts it was built from.
 * Any move, square, piece, number, class word or tactical term that the facts
 * do not support causes rejection. Used on every LLM output (in main and again
 * in the renderer) and, in tests, on every template.
 */

export interface Vocabulary {
  sans: Set<string>;
  squares: Set<string>;
  pieces: Set<string>;
  numbers: Set<string>;
  classWords: Set<string>;
  terms: Set<string>;
}

export type ValidationResult = { ok: true } | { ok: false; reason: string };

export const SAN_RE = /(?<![\w-])(?:O-O-O|O-O|0-0-0|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)[+#]?(?![\w])/g;
export const NUMBER_RE = /(?<![\w.])[+\-−]?\d+(?:\.\d+)?%?/g;
export const PIECE_WORDS: Record<string, string> = {
  king: 'king',
  kings: 'king',
  queen: 'queen',
  queens: 'queen',
  rook: 'rook',
  rooks: 'rook',
  bishop: 'bishop',
  bishops: 'bishop',
  knight: 'knight',
  knights: 'knight',
  pawn: 'pawn',
  pawns: 'pawn',
};
const SAN_PIECE: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };

export const CLASS_TERMS = Object.values(CLASS_WORD).map((w) => w.toLowerCase());

/** Tactical terms and the fact that licenses each. */
export const TERM_PATTERNS: [term: string, re: RegExp][] = [
  ['fork', /\bfork(s|ed|ing)?\b/i],
  ['pin', /\bpin(s|ned|ning)?\b/i],
  ['skewer', /\bskewer(s|ed|ing)?\b/i],
  ['discovered', /\bdiscover(ed|s|y)?\b/i],
  ['double check', /\bdouble[- ]check\b/i],
  ['mate', /\b(check)?mat(e|es|ed|ing)\b/i],
  ['back-rank', /\bback[- ]rank\b/i],
  ['sacrifice', /\bsacrific(e|es|ed|ing)\b|\bsac\b/i],
  ['promote', /\b(under)?promot(e|es|ed|ion|ing)\b/i],
  ['tablebase', /\btablebase\b/i],
  ['hanging', /\bhang(s|ing)?\b|\ben prise\b|\bundefended\b|\bunprotected\b/i],
  ['trap', /\btrap(s|ped|ping)?\b/i],
  ['deflection', /\bdeflect(s|ion|ing)?\b/i],
  ['decoy', /\bdecoy\b|\battraction\b/i],
  ['overload', /\boverload(s|ed|ing)?\b/i],
  ['zwischenzug', /\bzwischenzug\b|\bintermezzo\b|\bin-between move\b/i],
  ['x-ray', /\bx-?ray\b/i],
  ['interference', /\binterferen(ce|es)\b/i],
  ['clearance', /\bclearance\b/i],
  ['stalemate', /\bstalemate\b/i],
  ['draw', /\bdraw(n|s|ing)?\b/i],
  ['en passant', /\ben passant\b/i],
  ['castle', /\bcastl(e|es|ed|ing)\b/i],
  ['file', /\b[a-h]-file\b|\bopen file\b/i],
  ['rank', /\b(1st|2nd|3rd|[4-8]th|first|second|third|fourth|fifth|sixth|seventh|eighth) rank\b/i],
  ['diagonal', /\bdiagonal\b/i],
  ['outpost', /\boutpost\b/i],
  ['passed pawn', /\bpassed pawn\b|\bpasser\b/i],
  ['weak square', /\bweak (square|squares|pawn|pawns)\b/i],
  ['king safety', /\bking safety\b|\bexposed king\b/i],
  ['development', /\bdevelop(s|ed|ment|ing)?\b/i],
  ['center', /\bcent(er|re)\b/i],
  ['initiative', /\binitiative\b|\btempo\b|\bcompensation\b/i],
];

/**
 * Wording that claims an everyday idea, whatever words it uses. Text matching
 * one of these needs that idea among the facts.
 */
export const IDEA_CLAIMS: [Idea['kind'], RegExp][] = [
  ['develops', /\bdevelop\w*|\b(knight|bishop|pieces?) into the game\b|\boff its (starting|home) square\b|\bleaves? (its )?home\b|\bout of bed\b|\bbrings? (the|your|their) (knight|bishop) out\b/i],
  ['castles', /\bcastl\w*|\btucks? .{0,20}king away\b|\bto the (king|queen)side\b/i],
  ['centre-pawn', /\bclaim in the cent(er|re)\b|\bpawn into the cent(er|re)\b|\bspace in the cent(er|re)\b|\bpawn in the cent(er|re)\b/i],
  ['blocks-centre-pawn', /\bblocks?\b|\bblocked\b|\bin front of (your|their|its) [a-h]-pawn\b|\bnow stuck\b/i],
  ['early-queen', /\bqueen (comes |goes )?out\b(?! of)|\bearly stroll\b|\bbefore the knights and bishops\b|\bminor pieces (are )?still at home\b/i],
  ['moves-twice', /\btwice\b|\bmoves again\b/i],
  ['king-walk', /\bno longer castle\b|\bright to castle\b|\bcastling is gone\b|\bking (steps|moves) out\b/i],
  ['attacks', /\battack(s|ing|ed)?\b|\bgoes? after\b/i],
  ['defends', /\bprotect(s|ing|ed)?\b|\bcover(s|ing|ed)?\b|\bdefend(s|ing|ed)?\b/i],
  ['retreats', /\bout of danger\b|\bto safety\b|\bline of fire\b|\bretreat(s|ing|ed)?\b/i],
  ['trades', /\btrad(e|es|ed|ing)\b|\bswap(s|ped|ping)?\b/i],
  ['passed-pawn', /\bpassed pawn\b|\bpasser\b/i],
  ['king-active', /\bking (steps )?toward the cent(er|re)\b|\bking to the cent(er|re)\b/i],
];

/** Wording that says material was lost whatever was played; only true when the best line loses it too. */
export const EITHER_WAY_RE = /\beither way\b|\bno matter what\b|\bcould(?:n['’]t| not) (?:be )?saved?\b|\blost (?:anyway|regardless|in any case)\b|\bwould have been lost\b|\bwas going to be lost\b/i;

/** Ideas that other facts already license: a castling move in a line, or a discovered attack, fork or skewer for "attack". */
export function claimLicensed(kind: Idea['kind'], f: ExplainFacts): boolean {
  const kinds = new Set((f.ideas ?? []).map((i) => i.kind));
  if (kinds.has(kind)) return true;
  const motifs = [...f.motifsPlayed, ...f.motifsMissed, ...f.threats].map((m) => m.kind);
  if (kind === 'attacks') return motifs.some((k) => k === 'discovered-attack' || k === 'fork' || k === 'skewer');
  // Castling takes the king to safety.
  if (kind === 'retreats' && (kinds.has('castles') || /^O-O/.test(f.moveSan))) return true;
  // Giving up castling talks about castling.
  if (kind === 'castles') return kinds.has('king-walk') || /^O-O/.test(f.moveSan) || [...f.bestLineSan, ...f.replyLineSan].some((s) => s.startsWith('O-O'));
  return false;
}

/** Words that contradict a negative or positive classification. */
export const POSITIVE_WORDS = /\b(strong|excellent|brilliant|great|good|well played|correct|accurate|precise|best|wise|wisely|sensibl\w*|prudent\w*|clever\w*|nice\w*|smart\w*|well judged|well timed)\b/i;
export const NEGATIVE_WORDS = /\b(mistake|error|blunder|bad|weak|poor|inaccura\w*|dubious)\b/i;

export function stripSan(s: string): string {
  return s.replace(/[+#!?]+$/g, '').replace(/^0-0-0$/, 'O-O-O').replace(/^0-0$/, 'O-O');
}

function squaresOfSan(san: string): string[] {
  return [...san.matchAll(/[a-h][1-8]/g)].map((m) => m[0]);
}

export function addSan(v: Vocabulary, san: string | undefined) {
  if (!san) return;
  const s = stripSan(san);
  v.sans.add(s);
  for (const sq of squaresOfSan(s)) v.squares.add(sq);
  const piece = SAN_PIECE[s[0] ?? ''];
  if (s.startsWith('O-O')) {
    v.pieces.add('king');
    v.pieces.add('rook');
    v.terms.add('castle');
  } else v.pieces.add(piece ?? 'pawn');
  const promo = /=([QRBN])/.exec(s);
  if (promo) {
    v.pieces.add(SAN_PIECE[promo[1]!]!);
    v.terms.add('promote');
  }
  if (s.includes('x') && /^[a-h]x/.test(s) && !promo) {
    // A pawn capture onto an empty square would be en passant; we can't tell here, so don't license it.
  }
}

function addMotif(v: Vocabulary, m: Motif) {
  for (const san of m.lineSan) addSan(v, san);
  for (const p of [m.by, ...m.targets]) {
    if (!p) continue;
    v.pieces.add(p.role);
    v.squares.add(p.square);
  }
  if (m.gain !== undefined) v.numbers.add(String(m.gain));
  if (m.mateIn !== undefined) v.numbers.add(String(m.mateIn));
  const termByKind: Record<Motif['kind'], string[]> = {
    fork: ['fork'],
    pin: ['pin'],
    skewer: ['skewer'],
    'discovered-attack': ['discovered'],
    'discovered-check': ['discovered'],
    'double-check': ['double check'],
    hanging: ['hanging'],
    mate: ['mate'],
    'back-rank-mate': ['mate', 'back-rank', 'rank'],
    'mate-threat': ['mate'],
    promotion: ['promote'],
    underpromotion: ['promote'],
  };
  for (const t of termByKind[m.kind]) v.terms.add(t);
}

export /** What each everyday idea licenses: its pieces, squares and words. */
function addIdea(v: Vocabulary, i: Idea) {
  for (const p of [i.piece, i.target]) {
    if (!p) continue;
    v.pieces.add(p.role);
    v.squares.add(p.square);
  }
  const terms: Record<Idea['kind'], string[]> = {
    develops: ['development'],
    castles: ['castle', 'king safety'],
    'centre-pawn': ['center'],
    'blocks-centre-pawn': [],
    'early-queen': ['development'],
    'moves-twice': ['development'],
    'king-walk': ['castle'],
    attacks: [],
    defends: [],
    retreats: [],
    trades: [],
    'passed-pawn': ['passed pawn'],
    'king-active': ['center', 'activity'],
  };
  for (const t of terms[i.kind]) v.terms.add(t);
  if (i.kind === 'castles') ['king', 'rook'].forEach((r) => v.pieces.add(r));
  if (i.kind === 'early-queen') ['queen', 'knight', 'bishop'].forEach((r) => v.pieces.add(r));
  if (i.kind === 'king-walk' || i.kind === 'king-active') v.pieces.add('king');
}

export function addNumberText(v: Vocabulary, text: string | undefined) {
  if (!text) return;
  // "#−2" is mate in 2 for Black: allow the signed form and the bare mate distance.
  const mate = /^#[−-]?(\d+)$/.exec(text);
  if (mate) v.numbers.add(mate[1]!);
  for (const m of text.matchAll(NUMBER_RE)) v.numbers.add(normaliseNumber(m[0]));
}

export function normaliseNumber(n: string): string {
  return n.replace('−', '-').replace(/^\+/, '').replace(/%$/, '');
}

/** The full vocabulary an explanation of these facts may use. */
export function vocabulary(f: ExplainFacts): Vocabulary {
  const v: Vocabulary = {
    sans: new Set(),
    squares: new Set(),
    pieces: new Set(),
    numbers: new Set(),
    classWords: new Set([CLASS_WORD[f.cls].toLowerCase(), 'best']),
    terms: new Set(),
  };
  addSan(v, f.moveSan);
  addSan(v, f.bestSan);
  for (const s of f.bestLineSan) addSan(v, s);
  for (const s of f.replyLineSan) addSan(v, s);
  if (f.miss) {
    addSan(v, f.miss.opponentSan);
    v.numbers.add(String(f.miss.opportunityPct));
  }
  for (const m of [...f.motifsPlayed, ...f.motifsMissed, ...f.threats]) addMotif(v, m);
  for (const p of [f.loses, f.sacrifice]) {
    if (!p) continue;
    v.pieces.add(p.role);
    v.squares.add(p.square);
  }
  if (f.took) v.pieces.add(f.took);
  if (f.sacrifice) v.terms.add('sacrifice');
  if (f.loses || f.materialLost) v.terms.add('hanging');
  if (f.allowsMateIn !== undefined || f.missedMateIn !== undefined || f.matesIn !== undefined || f.fasterMateIn !== undefined) v.terms.add('mate');
  if (f.tablebase) {
    v.terms.add('tablebase');
    if ([f.tablebase.before, f.tablebase.after].some((c) => c === 'draw' || c === 'cursed-win' || c === 'blessed-loss')) v.terms.add('draw');
  }
  for (const idea of f.ideas ?? []) addIdea(v, idea);
  addNumberText(v, f.evalBefore);
  addNumberText(v, f.evalAfter);
  addNumberText(v, f.bestEval);
  for (const n of [f.lossPct, f.onlyMoveGap, f.allowsMateIn, f.missedMateIn, f.fasterMateIn, f.playedMateIn, f.matesIn, f.moveNumber, f.materialLost]) {
    if (n !== undefined) v.numbers.add(String(n));
  }
  // Evaluations keep their sign: "2.4" for a −2.4 position would flip who is better.
  return v;
}

const isErrorClass = (c: ExplainFacts['cls']) => c === 'inaccuracy' || c === 'mistake' || c === 'blunder' || c === 'miss';
const isPositiveClass = (c: ExplainFacts['cls']) => c === 'brilliant' || c === 'great' || c === 'best' || c === 'excellent';

export const MAX_LENGTH = 360;

export function validateExplanation(text: string, f: ExplainFacts): ValidationResult {
  const raw = text.trim();
  if (!raw) return { ok: false, reason: 'empty' };
  if (raw.length > MAX_LENGTH) return { ok: false, reason: 'too long' };
  if (/[\n\r*_#`<>[\]{}|]/.test(raw.replace(/#[−-]?\d/g, '').replace(/([a-h1-8KQRBNO=]|O-O)#/g, '$1'))) return { ok: false, reason: 'formatting characters' };
  if (!raw.includes(stripSan(f.moveSan))) return { ok: false, reason: 'does not mention the move' };
  // Opening names ("Queen's Gambit", "Two Knights Defense") are facts in themselves.
  const t = f.openingName ? raw.split(f.openingName).join(' ') : raw;
  const sentences = t.split(/[.!?](?:\s|$)/).filter((s) => s.trim().length > 0);
  // A leading class label ("Blunder.") counts as a sentence.
  if (sentences.length > 4) return { ok: false, reason: 'too many sentences' };

  const v = vocabulary(f);

  // Moves and squares
  let rest = t;
  for (const m of t.matchAll(SAN_RE)) {
    const tok = stripSan(m[0]);
    if (/^[a-h][1-8]$/.test(tok)) {
      if (!v.squares.has(tok) && !v.sans.has(tok)) return { ok: false, reason: `unsupported square ${tok}` };
    } else if (!v.sans.has(tok)) {
      return { ok: false, reason: `unsupported move ${tok}` };
    }
    rest = rest.replace(m[0], ' ');
  }

  // Numbers (after removing move tokens, so "e4" doesn't read as 4)
  for (const m of rest.matchAll(NUMBER_RE)) {
    const n = normaliseNumber(m[0]);
    if (!v.numbers.has(n)) return { ok: false, reason: `unsupported number ${m[0]}` };
  }

  const lower = t.toLowerCase();

  // Pieces
  for (const m of lower.matchAll(/\b[a-z]+\b/g)) {
    const piece = PIECE_WORDS[m[0]];
    if (piece && !v.pieces.has(piece)) return { ok: false, reason: `unsupported piece ${m[0]}` };
  }

  // Classification words: only this move's class (and "best"). "Forced mate" is not a class.
  const classScan = lower.replace(/\bforced mate\b/g, ' mate');
  for (const w of CLASS_TERMS) {
    if (new RegExp(`\\b${w}\\b`, 'i').test(classScan) && !v.classWords.has(w)) {
      return { ok: false, reason: `contradicting class word ${w}` };
    }
  }

  // Tactical and strategic terms must be licensed by facts.
  for (const [term, re] of TERM_PATTERNS) {
    if (re.test(t) && !v.terms.has(term)) return { ok: false, reason: `unsupported term ${term}` };
  }

  // Everyday ideas must have been detected.
  for (const [kind, re] of IDEA_CLAIMS) {
    if (re.test(t) && !claimLicensed(kind, f)) return { ok: false, reason: `unsupported idea ${kind}` };
  }

  if (EITHER_WAY_RE.test(t) && !f.lostEitherWay) return { ok: false, reason: 'unsupported either-way claim' };

  // Tone must agree with the classification.
  const withoutOwnWord = lower.replace(new RegExp(`\\b${CLASS_WORD[f.cls].toLowerCase()}\\b`, 'g'), ' ').replace(/\bbest was\b|\bbest move\b|\bbest\b/g, ' ');
  if (isErrorClass(f.cls) && POSITIVE_WORDS.test(withoutOwnWord)) return { ok: false, reason: 'praises an error' };
  if (isPositiveClass(f.cls) && NEGATIVE_WORDS.test(withoutOwnWord)) return { ok: false, reason: 'criticises a good move' };

  return { ok: true };
}

export const BUBBLE_MAX_LENGTH = 300;
const PHASE_WORD = /\b(opening|middlegame|middle game|endgame|end game)\b/gi;

/**
 * Validates a coach-bubble sentence for a move: the explanation rules (moves,
 * squares, pieces, numbers, class words, licensed terms, tone), plus:
 * "you" only on the user's moves and "your opponent" only on theirs, and
 * phase words only for the move's own phase. The bubble need not name the
 * move, since its headline does.
 */
export function validateBubble(text: string, f: ExplainFacts, perspective: 'you' | 'opponent' | 'neutral'): ValidationResult {
  const raw = text.trim();
  if (!raw) return { ok: false, reason: 'empty' };
  if (raw.length > BUBBLE_MAX_LENGTH) return { ok: false, reason: 'too long' };
  if (raw.includes('!')) return { ok: false, reason: 'exclamation mark' };
  const mentionsOpponent = /\byour opponent\b/i.test(raw);
  const mentionsYou = /\byou(r)?\b/i.test(raw.replace(/\byour opponent\b/gi, ' '));
  if (mentionsOpponent && perspective !== 'opponent') return { ok: false, reason: 'says "your opponent" about your own move' };
  if (mentionsYou && perspective !== 'you') return { ok: false, reason: 'says "you" about the opponent' };
  const named = f.openingName ? raw.split(f.openingName).join(' ') : raw;
  for (const m of named.replace(/\bopening theory\b/gi, ' ').matchAll(PHASE_WORD)) {
    if (m[1]!.toLowerCase().replace(' ', '') !== f.phase) return { ok: false, reason: `wrong phase ${m[1]}` };
  }
  // Reuse the explanation checks; the bubble is allowed not to name the move.
  const withMove = raw.includes(stripSan(f.moveSan)) ? raw : `${f.moveSan}: ${raw}`;
  return validateExplanation(withMove, f);
}
