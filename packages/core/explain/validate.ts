import type { Role } from 'chessops/types';
import { PIECE_VALUE } from '../chess/material';
import type { ExplainFacts } from './facts';
import { CLASS_WORD } from './facts';
import type { Motif, PieceRef } from '../tactics/motifs';
import type { Idea } from '../ideas/ideas';
import type { PointKind } from '../positional/points';
import type { GainKind, HarmKind } from './contrast';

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
  ['threat', /\bthreat(s|en|ens|ened|ening)?\b/i],
  ['loose', /\bloose\b|\bno longer safe\b|\bunder attack\b|\bnothing defends\b|\bdefenders?\b|\bdoes(?:n['’]t| not) deal with\b/i],
  ['king cover', /\bking['’]s cover\b|\bloosens?\b|\bweakens? (?:the|your|their|its) king\b|\blands next to the king\b/i],
  ['opened line', /\bopen(s|ed|ing)? (?:the|a) (?:diagonal|file|rank)\b/i],
  ['positional', /\bpositional\b|\bcomes? out (?:level|the same)\b|\blonger-term\b|\bwhere the pieces go\b/i],
  ['outlook', /\bboth sides play well\b|\bends? up\b|\bmore danger\b|\b(?:less|more) room\b|\bopen file\b|\bboth bishops\b/i],
  ['trapped', /\bno safe square\b|\bnowhere to go\b/i],
  ['nothing lost', /\bnothing is (won or lost|lost|won)\b/i],
];

const TAKES_BACK = /, but ([^\s,]+?)[+#]? takes back, and a (\w+) is worth more than a (\w+)/;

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
  ['defends', /\bprotect(s|ing|ed)?\b|(?<!king['’]s )\bcover(s|ing|ed)?\b|\bdefend(s|ing|ed)?\b/i],
  ['retreats', /\bout of danger\b|\bto safety\b|\bline of fire\b|\bretreat(s|ing|ed)?\b/i],
  ['trades', /\btrad(e|es|ed|ing)\b|\bswap(s|ped|ping)?\b/i],
  ['passed-pawn', /\bpassed pawn\b|\bpasser\b/i],
  ['checks', /\bgives? check\b/i],
  ['takes-back', /\btak(?:es?|ing) back\b|\brecaptur\w*/i],
  ['escapes-check', /\bout of check\b/i],
  ['seventh-rank', /\bamong the pawns\b/i],
  ['open-file', /\b(?:half-)?open [a-h]-file\b/i],
  ['outpost', /\bchase it away\b/i],
  ['blockades', /\bstops? the passed pawn\b|\bblockad\w*/i],
  ['offers-trade', /\boffers? (?:a|to) trade\b/i],
  ['opens-line', /\bpath for the bishop\b/i],
  ['clears-castling', /\bclears? the way to castle\b/i],
  ['backs-up', /\bbacks? up\b/i],
  ['gains-space', /\bgains? space\b/i],
  ['luft', /\bway out from the back\b|\bescape square\b/i],
  ['more-squares', /\bmore squares\b/i],
  ['guards-pawn', /\blooks? after the pawn\b|\bpawn on [a-h][1-8] safe\b/i],
  ['all-protected', /\beverything protected\b|\bnothing loose\b|\bevery piece safe\b/i],
  ['king-active', /\bking (steps )?toward the cent(er|re)\b|\bking to the cent(er|re)\b/i],
];

/** Wording that claims what separates two moves (contrast.ts); each needs that difference among the facts. */
export const CONTRAST_CLAIMS: [(HarmKind | GainKind)[], RegExp][] = [
  [['king-helped'], /\bhelps the other king\b/i],
  [['pawn-runs'], /\bpassed pawn run\b/i],
  [['pawn-costs'], /\bstopping it costs\b/i],
  [['leaves-square'], /\bwas guarding\b/i],
  [['chased'], /\bdoesn't stay on \w\w for long\b/i],
  [['trades-behind'], /\bwhile behind\b/i],
  [['king-stays'], /\bcan no longer castle\b/i],
  [['king-joins'], /\bking (?:off the back rank|next to|up to help|closer to) /i],
  [['guards-ahead'], /\bwhere the passed pawn wants to go\b/i],
  [['pushes-pawn'], /\bpush(?:es)? the passed pawn\b/i],
  [['rook-behind'], /\brook behind\b/i],
  [['catches-pawn'], /\bclose enough to catch\b/i],
  [['opposition'], /\bopposition\b/i],
  [['trades-ahead'], /\bwhile ahead\b/i],
  [['chases'], /\bwhich has to move\b|\bhits? the (?:knight|bishop|rook|queen) on\b/i],
  [['castles-soon'], /\bready for O-O/i],
  [['frees-piece'], /\bgets? the (?:knight|bishop|rook) into the game\b/i],
  [['wakes-piece'], /\bmakes? room for\b/i],
  [['pawn-break'], /\bchallenges? the pawn\b/i],
  [['joins-attack'], /\battack on the king\b/i],
  [['prevents'], /\bstops? (?=[KQRBNO]|[a-h][x1-8])/],
];
const contrastKinds = (f: ExplainFacts) => new Set<string>([...(f.contrast?.harms ?? []), ...(f.contrast?.gains ?? []), ...(f.sets ?? [])].map((x) => x.kind));

/** Wording that says material was lost whatever was played; only true when the best line loses it too. */
export const EITHER_WAY_RE = /\beither way\b|\bno matter what\b|\bcould(?:n['’]t| not) (?:be )?saved?\b|\blost (?:anyway|regardless|in any case)\b|\bwould have been lost\b|\bwas going to be lost\b/i;

/** Wording that says the move played was the engine's own first choice. */
export const TOP_MOVE_RE = /\b(?:that['’]s|this (?:is|was)|you (?:found|played)) the engine['’]s (?:top|first|favou?rite|own)? ?(?:move|choice|pick)\b|^(?:[^:]*: ?)?the engine['’]s first choice\b|\bengine agrees\b|\bwhat the engine wanted\b/i;

/** Wording that says the engine couldn't settle whether the move was an error. */
export const CLOSE_CALL_RE = /\bclose call\b/i;

/** Ideas that other facts already license: a castling move in a line, or a discovered attack, fork or skewer for "attack". */
export function claimLicensed(kind: Idea['kind'], f: ExplainFacts): boolean {
  const kinds = new Set((f.ideas ?? []).map((i) => i.kind));
  if (kinds.has(kind)) return true;
  const apart = contrastKinds(f);
  const some = (...ks: (HarmKind | GainKind)[]) => ks.some((k) => apart.has(k));
  if (kind === 'passed-pawn' && some('pawn-runs', 'king-joins', 'guards-ahead', 'stops-pawn', 'pushes-pawn', 'rook-behind', 'catches-pawn')) return true;
  if (kind === 'blockades' && some('stops-pawn')) return true;
  if (kind === 'defends' && some('king-helped')) return true;
  if (kind === 'trades' && some('trades-ahead', 'trades-behind')) return true;
  if (kind === 'castles' && some('castles-soon', 'king-stays')) return true;
  if (kind === 'king-walk' && some('king-stays')) return true;
  if (kind === 'attacks' && some('joins-attack', 'chases')) return true;
  if (kind === 'develops' && some('frees-piece')) return true;
  if (kind === 'king-active' && some('king-joins')) return true;
  // The better move's own ideas, for the "Better was …, which …" clause.
  const bestKinds = new Set((f.bestIdeas ?? []).map((i) => i.kind));
  if (bestKinds.has(kind)) return true;
  if (f.outlook && ((kind === 'outpost' && f.outlook.kind === 'outpost') || (kind === 'passed-pawn' && f.outlook.kind === 'passed-pawn') || (kind === 'defends' && f.outlook.kind === 'isolated'))) return true;
  if (kind === 'seventh-rank' && f.outlook?.kind === 'seventh') return true;
  if (kind === 'checks') return !!f.kingCover?.check || [f.moveSan, ...f.bestLineSan, ...f.replyLineSan].some((s) => s.endsWith('+'));
  // Offering a trade is about trading, a passed pawn stopped is a passed pawn, and so on.
  const either = (...ks: Idea['kind'][]) => ks.some((k) => kinds.has(k) || bestKinds.has(k));
  if (kind === 'trades' && either('offers-trade')) return true;
  if (kind === 'passed-pawn' && either('blockades')) return true;
  if (kind === 'castles' && either('clears-castling')) return true;
  if (kind === 'defends' && either('all-protected')) return true;
  if (kind === 'defends' && (f.betterDoes?.kind === 'protects' || f.betterDoes?.kind === 'covers' || !!f.missedWin?.attacks?.undefended)) return true;
  if (kind === 'retreats' && f.betterDoes?.kind === 'moves') return true;
  if (kind === 'attacks' && (f.ignoredThreat || f.missedWin?.attacks || f.trapped)) return true;
  const motifs = [...f.motifsPlayed, ...f.motifsMissed, ...f.threats].map((m) => m.kind);
  if (kind === 'takes-back' && motifs.includes('in-between')) return true;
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
  if (m.square) v.squares.add(m.square);
  if (m.defender) v.pieces.add(m.defender.role);
  if (m.kind === 'queening') v.pieces.add('queen').add('pawn');
  if (m.kind === 'sacrifice') v.pieces.add(m.by?.role ?? 'pawn');
  for (const san of [m.then, m.sets]) addSan(v, san);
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
    'removes-defender': [],
    deflection: ['deflection'],
    attraction: ['decoy'],
    interference: ['interference'],
    clearance: ['clearance'],
    'in-between': ['zwischenzug'],
    'x-ray': ['x-ray'],
    trapped: ['trap'],
    'en-passant': ['en passant'],
    queening: ['promote'],
    sacrifice: ['sacrifice'],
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
    'takes-back': [],
    takes: [],
    'escapes-check': [],
    checks: [],
    pins: ['pin'],
    'guards-pawn': [],
    'seventh-rank': ['rank'],
    'open-file': ['file'],
    outpost: ['outpost'],
    blockades: ['passed pawn'],
    'offers-trade': [],
    'opens-line': [],
    'clears-castling': ['castle'],
    'backs-up': [],
    'gains-space': [],
    luft: ['back-rank'],
    'more-squares': [],
    'all-protected': ['loose'],
  };
  for (const t of terms[i.kind]) v.terms.add(t);
  if (i.kind === 'castles') ['king', 'rook'].forEach((r) => v.pieces.add(r));
  if (i.kind === 'early-queen') ['queen', 'knight', 'bishop'].forEach((r) => v.pieces.add(r));
  if (i.kind === 'king-walk' || i.kind === 'king-active' || i.kind === 'pins' || i.kind === 'luft') v.pieces.add('king');
  if (i.kind === 'outpost' || i.kind === 'seventh-rank') v.pieces.add('pawn');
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

function addPiece(v: Vocabulary, p: PieceRef | undefined) {
  if (!p) return;
  v.pieces.add(p.role);
  v.squares.add(p.square);
}

/** The reasons behind an error (explain/reasons.ts): their moves, pieces and squares, and the wording each one licenses. */
function addReasons(v: Vocabulary, f: ExplainFacts) {
  if (f.loose) {
    addPiece(v, f.loose.piece);
    addSan(v, f.loose.replySan);
    if (f.loose.forRole) v.pieces.add(f.loose.forRole);
    v.terms.add('loose');
  }
  if (f.ignoredThreat) {
    addPiece(v, f.ignoredThreat.piece);
    addSan(v, f.ignoredThreat.bySan);
    addSan(v, f.ignoredThreat.replySan);
    if (f.ignoredThreat.forRole) v.pieces.add(f.ignoredThreat.forRole);
    v.terms.add('loose');
    v.terms.add('threat');
  }
  if (f.opensLine) {
    addPiece(v, f.opensLine.moved);
    addPiece(v, f.opensLine.pinned);
    addSan(v, f.opensLine.replySan);
    v.pieces.add('king');
    v.terms.add('opened line');
    v.terms.add('open position');
    if (f.opensLine.line === 'diagonal') v.terms.add('diagonal');
    if (f.opensLine.pinned) v.terms.add('pin');
  }
  if (f.threat) {
    addSan(v, f.threat.replySan);
    for (const s of f.threat.lineSan) addSan(v, s);
    if (f.threat.motif) addMotif(v, f.threat.motif);
    addPiece(v, f.threat.wins);
    if (f.threat.winsFor) v.pieces.add(f.threat.winsFor);
    v.terms.add('threat');
    if (f.threat.mateIn !== undefined) {
      v.terms.add('mate');
      v.numbers.add(String(f.threat.mateIn));
    }
  }
  if (f.trapped) {
    addPiece(v, f.trapped.piece);
    addSan(v, f.trapped.bySan);
    v.terms.add('trap');
    v.terms.add('trapped');
    v.terms.add('loose');
  }
  if (f.kingCover) {
    addSan(v, f.kingCover.landingSan);
    v.pieces.add('pawn');
    v.pieces.add('king');
    v.terms.add('king cover');
  }
  if (f.missedWin) {
    addPiece(v, f.missedWin.wins);
    if (f.missedWin.winsFor) v.pieces.add(f.missedWin.winsFor);
    if (f.missedWin.net <= 2 && !f.missedWin.wins) v.pieces.add('pawn');
    addPiece(v, f.missedWin.attacks?.piece);
    if (f.missedWin.attacks?.undefended) v.terms.add('loose');
  }
  if (f.lineLoss) {
    for (const s of f.lineLoss.lineSan) addSan(v, s);
    if (f.lineLoss.net <= 2) v.pieces.add('pawn');
    v.terms.add('loose');
    v.terms.add('hanging');
  }
  if (f.betterDoes) {
    addPiece(v, f.betterDoes.piece);
    if (f.betterDoes.square) v.squares.add(f.betterDoes.square);
  }
  for (const s of f.plan ?? []) addSan(v, s);
  if (f.plan) v.terms.add('positional');
  if (f.planQuiet) v.terms.add('nothing lost');
  if (f.outlook) {
    v.terms.add('outlook');
    const uses: Partial<Record<PointKind, { terms?: string[]; pieces?: string[] }>> = {
      king: { pieces: ['king'] },
      'passed-pawn': { terms: ['passed pawn'], pieces: ['pawn'] },
      isolated: { pieces: ['pawn'] },
      doubled: { pieces: ['pawn'] },
      outpost: { terms: ['outpost'], pieces: ['knight', 'pawn'] },
      'open-file': { terms: ['file'], pieces: ['rook'] },
      seventh: { pieces: ['rook', 'pawn'] },
      'bishop-pair': { pieces: ['bishop'] },
      'king-active': { pieces: ['king'] },
    };
    for (const t of uses[f.outlook.kind]?.terms ?? []) v.terms.add(t);
    for (const p of uses[f.outlook.kind]?.pieces ?? []) v.pieces.add(p);
  }
  if (f.loses || f.materialLost) v.terms.add('loose');
  if (f.materialLost === 2 || f.threat?.gain === 2) v.pieces.add('pawn');
  for (const x of [...(f.contrast?.harms ?? []), ...(f.contrast?.gains ?? []), ...(f.sets ?? [])]) {
    addPiece(v, x.piece);
    addPiece(v, x.target);
    addSan(v, x.san);
    if (x.square) v.squares.add(x.square);
    for (const p of ['pawn', 'king']) v.pieces.add(p);
    if (/pawn|king|rook/.test(x.kind) || x.kind === 'guards-ahead') v.terms.add('passed pawn');
    if (x.kind === 'king-joins') ['back-rank', 'center'].forEach((t) => v.terms.add(t));
    if (x.kind === 'castles-soon' || x.kind === 'king-stays') v.terms.add('castle');
    if (x.kind === 'rook-behind') v.pieces.add('rook');
  }
  if (f.allowsMateIn !== undefined || f.threats.length || [...f.motifsPlayed, ...f.motifsMissed].some((m) => m.kind === 'mate-threat')) v.terms.add('threat');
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
  if (f.allowsMateIn !== undefined || f.missedMateIn !== undefined || f.matesIn !== undefined || f.fasterMateIn !== undefined || f.hastensMate) v.terms.add('mate');
  if (f.tablebase) {
    v.terms.add('tablebase');
    if ([f.tablebase.before, f.tablebase.after].some((c) => c === 'draw' || c === 'cursed-win' || c === 'blessed-loss')) v.terms.add('draw');
  }
  if (f.draws) {
    v.terms.add('draw');
    if (f.draws === 'stalemate') v.terms.add('stalemate');
    if (f.draws === 'fifty-moves') v.pieces.add('pawn');
  }
  for (const idea of f.ideas ?? []) addIdea(v, idea);
  for (const idea of f.bestIdeas ?? []) addIdea(v, idea);
  addReasons(v, f);
  addNumberText(v, f.evalBefore);
  addNumberText(v, f.evalAfter);
  addNumberText(v, f.bestEval);
  for (const n of [f.lossPct, f.onlyMoveGap, f.allowsMateIn, f.missedMateIn, f.fasterMateIn, f.playedMateIn, f.matesIn, f.hastensMate?.to, f.moveNumber, f.materialLost]) {
    if (n !== undefined) v.numbers.add(String(n));
  }
  // Evaluations keep their sign: "2.4" for a −2.4 position would flip who is better.
  return v;
}

const isErrorClass = (c: ExplainFacts['cls']) => c === 'inaccuracy' || c === 'mistake' || c === 'blunder' || c === 'miss';
const isPositiveClass = (c: ExplainFacts['cls']) => c === 'brilliant' || c === 'great' || c === 'best' || c === 'excellent';

export const MAX_LENGTH = 360;

const EVAL_SENTENCE = /\b(evaluation|eval|engine score|winning chances|advantage (?:grows|drops|shrinks|swings))\b/i;

/** Some sentence other than the headline, the evaluation and a bare "Better was X" says something. */
function givesReason(sentences: string[], f: ExplainFacts): boolean {
  const headline = new RegExp(`^\\s*${escapeRe(stripSan(f.moveSan))}[+#]? is (an? )?\\w+\\s*$`, 'i');
  const bare = /^\s*(better was|the engine prefers|the engine's choice was)\s+\S+\s*$|^\s*the engine prefers another move here\s*$/i;
  const prefix = new RegExp(`^\\s*${escapeRe(stripSan(f.moveSan))}[+#]?:\\s*`);
  return sentences.map((s) => s.replace(prefix, '')).some((s) => !headline.test(s) && !bare.test(s) && !EVAL_SENTENCE.test(s) && !/^\s*[A-Z][a-z]+\s*$/.test(s));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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

  // "Kxf7 takes back, and a knight is worth more than a pawn" is about the reply, and must be true of what was taken.
  const swap = TAKES_BACK.exec(t);
  if (swap) {
    const [lost, got] = [PIECE_WORDS[swap[2]!], PIECE_WORDS[swap[3]!]];
    const landed = f.moveSan.replace(/=[QRBN]|[+#]/g, '').slice(-2);
    const lostOnes = [f.loose?.piece, f.loses, ...f.threats.flatMap((m) => m.targets)];
    if (swap[1] !== stripSan(f.replyLineSan[0] ?? '') || got !== f.took || !lostOnes.some((p) => p?.role === lost && p?.square === landed) || PIECE_VALUE[lost as Role] <= PIECE_VALUE[got as Role]) {
      return { ok: false, reason: 'unsupported exchange' };
    }
  }

  // Everyday ideas must have been detected.
  const ideas = t.replace(TAKES_BACK, ' ');
  for (const [kind, re] of IDEA_CLAIMS) {
    if (re.test(ideas) && !claimLicensed(kind, f)) return { ok: false, reason: `unsupported idea ${kind}` };
  }

  const apart = contrastKinds(f);
  for (const [kinds, re] of CONTRAST_CLAIMS) {
    if (kinds[0] === 'king-stays' && f.ideas?.some((i) => i.kind === 'king-walk')) continue;
    if (re.test(t) && !kinds.some((k) => apart.has(k))) return { ok: false, reason: `unsupported difference ${kinds[0]}` };
  }

  // A best move that isn't the engine's own first choice may be as good, but it isn't the top move.
  if (TOP_MOVE_RE.test(t) && f.bestSan) return { ok: false, reason: 'not the engine\'s top move' };

  if (CLOSE_CALL_RE.test(t) && !f.closeCall) return { ok: false, reason: 'not a close call' };

  if (/\bwhatever was played\b/i.test(t) && /\bmate was coming\b/i.test(t) && !f.matedAnyway) return { ok: false, reason: 'unsupported either-way claim' };
  if (/\bputs it off for longer\b/i.test(t) && !f.hastensMate) return { ok: false, reason: 'unsupported claim about the mate' };
  if (EITHER_WAY_RE.test(t) && !f.lostEitherWay) return { ok: false, reason: 'unsupported either-way claim' };

  // An error needs a reason: the evaluation and the better move alone don't teach anything.
  if (isErrorClass(f.cls) && !givesReason(sentences, f)) return { ok: false, reason: 'no reason given' };

  // Tone must agree with the classification.
  const withoutOwnWord = lower.replace(new RegExp(`\\b${CLASS_WORD[f.cls].toLowerCase()}\\b`, 'g'), ' ').replace(/\bbest was\b|\bbest move\b|\bbest\b/g, ' ');
  if (isErrorClass(f.cls) && POSITIVE_WORDS.test(withoutOwnWord)) return { ok: false, reason: 'praises an error' };
  if (isPositiveClass(f.cls) && NEGATIVE_WORDS.test(withoutOwnWord)) return { ok: false, reason: 'criticises a good move' };

  return { ok: true };
}

export const BUBBLE_MAX_LENGTH = 300;
const PHASE_WORD = /\b(opening|middlegame|middle game|endgame|end game)\b/gi;

/**
 * Validates a bubble's sentence for a move: the explanation rules (moves,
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
