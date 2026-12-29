import { SAN_RE, TERM_PATTERNS, type ValidationResult } from '../explain/validate';
import type { Color } from '../types';
import { LEVEL, type PieceName, type Story } from './story';
import { rival, storyFacts, teller, type Telling } from './tell';

/**
 * Decides whether a model's telling of a game may be shown. Every sentence
 * says which facts it rests on, and may speak only of the phases, pieces and
 * numbers in those. It names no move or square, claims only what the story
 * says, and never credits the wrong player. When in doubt it says no: Margin's
 * own wording is always there.
 */
export interface ModelTelling {
  headline: string;
  sentences: { text: string; from: string[] }[];
}

const MAX_HEADLINE = 90;
const MAX_TEXT = 480;
const MAX_SENTENCES = 5;

/** Claims the facts never support, however they are put. */
const NEVER: [string, RegExp][] = [
  ['chess idea', /\b(?:attack\w*|king|castl\w*|kingside|queenside|cent(?:er|re)|gambit|theory|strateg\w*|plan\w*|combination\w*|tactic\w*|calculat\w*|sacrific\w*|promot\w*|exchange\w*|trad(?:e|es|ed|ing)(?! (?:the lead|leads|blows|(?:big )?mistakes))|initiative|tempo|position(?:al|ally)|structure)\b/i],
  ['pace', /\b(?:quick\w*|swift\w*|rapid\w*|brief\w*|slow\w*|gradual\w*|steadi\w*|immediate\w*|instant\w*|right away|at once|suddenly|marathon|grind\w*|ground)\b/i],
  ['margin', /\b(?:eas(?:y|ily)|comfortabl\w*|dominat\w*|crush\w*|one-sided|effortless\w*|narrow\w*|barely|nail-?biter|flawless\w*|perfect\w*|brillian\w*|convincing\w*|dominant|overwhelm\w*)\b/i],
  ['state of mind', /\b(?:careless\w*|nerv\w*|panic\w*|greed\w*|confiden\w*|lazy|tired|hesitat\w*|overlook\w*|forgot\w*|frustrat\w*|lucky|luck|deserved\w*)\b/i],
  ['size of the mistake', /\b(?:inaccura\w*|terrible|awful|horrible|tiny|small|slight\w*|minor|only(?! (?:to|for)\b)|fatal)\b/i],
];
const LICENSED_TERMS = new Set(['mate', 'draw', 'stalemate']);

const ROLES = ['pawn', 'knight', 'bishop', 'rook', 'queen'] as const satisfies readonly PieceName[];
const PIECE = `(${ROLES.join('|')})s?\\b`;
const A = '(?:a|the|your|their|his|her)';
const NAMED = '(your opponent|you|white|black)\\b';

const SIDE = /\b(?:your opponent|you|they|white|black)\b/gi;
/** Only the winner. */
const WON = new RegExp(`\\b(?:won(?! ${A} ${PIECE})|win|wins|victory|never looked back|sealed|closed (?:it|the game) out|stayed (?:ahead|in front)|held on(?! until)|kept (?:it|the lead|control)|(?:didn['’]t|never) let go|deliver\\w*|to the end|capitali[sz]\\w*|convert\\w*|finish\\w*)\\b`, 'i');
/** Only the loser. What was lost, and whose mistake it was, are looked at on their own. */
const LOST = new RegExp(`\\b(?:lost(?! (?:${A}|that|control|ground)\\b)|lost (?:the|this|that) game|lose|loses|resign\\w*|ran out|left the game|walked away|collapse\\w*|fell apart)\\b`, 'i');
/** Only a side that made one of the big mistakes. */
const SLIPPED = /\b(?:mistakes?|slip(?:s|ped)?(?! away)(?: up)?|errors?|went wrong|missteps?|stumbl\w*|blunder\w*)\b/i;
/** Only a side that was ahead at some point. */
const LED = /\b(?:ahead|better|in front|on top|upper hand|in control|control|took over|advantage|winning|edge|lead|led)\b(?! (?:right |straight )?(?:back )?to (?:your opponent|you|white|black)\b)/i;
/** Only a side whose opponent was ahead at some point. */
const TRAILED = new RegExp(`\\b(?:behind|worse|losing(?! (?:${A}|that|control|ground)\\b)|in trouble|struggl\\w*|under pressure|on the back foot|trail\\w*|back from)\\b`, 'i');
/** Only a side that had been losing. */
const COMEBACK = /\b(?:come ?back|came back|fought (?:your |their )?(?:way )?back|turned (?:it|things|the tables) around|recover\w*|rall(?:y|ied))\b/i;
const LET_GO = '(?:lost|losing|dropp\\w*|gave (?:up|away)|let go of)';
const GAINED = '(?:won|winning|took|taking|captur\\w*|grabb\\w*|picked up|snatch\\w*)';

const no = (reason: string): ValidationResult => ({ ok: false, reason });

/** What the story says of each side. */
interface Claims {
  white: string;
  black: string;
  winner?: Color;
  led: Set<Color>;
  /** Sides that were losing and got back to level or better. */
  back: Set<Color>;
  /** Moves the review calls mistakes. */
  slips: { by: Color; missedMate?: boolean }[];
  /** Sides whose chances ran down over several moves, none of them a mistake. */
  slid: Set<Color>;
  /** Pieces a side lost, or left to be taken. */
  lost: { by: Color; piece: PieceName }[];
}

function claimsOf(s: Story): Claims {
  const them: Color = s.side === 'w' ? 'b' : 'w';
  const names = { [s.side]: teller(s), [them]: rival(s) } as Record<Color, string>;
  const c: Claims = {
    white: names.w,
    black: names.b,
    ...(s.result === 'draw' ? {} : { winner: s.result === 'win' ? s.side : them }),
    led: new Set([...(Math.max(s.high, s.final) >= 65 ? [s.side] : []), ...(Math.min(s.low, s.final) <= 35 ? [them] : [])]),
    back: new Set(),
    slips: [],
    slid: new Set(),
    lost: [],
  };
  // Also when it happened among mistakes on both sides, which no single chapter shows.
  if (s.result !== 'loss' && s.low <= 20) c.back.add(s.side);
  if (s.result !== 'win' && s.high >= 80) c.back.add(them);
  for (const x of s.chapters) {
    const by = x.kind === 'rise' ? them : s.side;
    if (x.kind === 'rise' && x.start <= 30 && x.end >= LEVEL.low) c.back.add(s.side);
    if (x.kind === 'fall' && x.start >= 70 && x.end <= LEVEL.high) c.back.add(them);
    if (x.kind === 'wild') c.slips.push({ by: s.side }, { by: them });
    else if (x.mistakes || x.cause) c.slips.push({ by, missedMate: x.cause?.kind === 'missed-mate' });
    else if (x.kind !== 'quiet') c.slid.add(by);
    if (x.cause?.kind === 'lost' || x.cause?.kind === 'left') c.lost.push({ by, piece: x.cause.piece });
    for (const piece of Object.keys(x.won ?? {}) as PieceName[]) c.lost.push({ by: them, piece });
    for (const piece of Object.keys(x.lost ?? {}) as PieceName[]) c.lost.push({ by: s.side, piece });
  }
  return c;
}

const NUMBERS = /\b(?:twice|two|three|four|five|six|seven|eight|nine|ten|dozen\w*)\b/gi;
const PHASES: [RegExp, RegExp][] = [
  [/\bopening\b|\bearly\b|\bstart(?:ed)?\b/i, /opening|early|start/i],
  [/\bmiddle ?game\b/i, /middlegame/i],
  [/\bend ?game\b|\blate\b/i, /endgame/i],
];

export function checkTelling(m: ModelTelling, s: Story): ValidationResult {
  const facts = new Map(storyFacts(s).map((f, i) => [f.id, { ...f, at: i }]));
  const headline = m.headline.trim();
  const texts = m.sentences.map((x) => x.text.trim());
  const text = texts.join(' ');
  if (!headline || headline.length > MAX_HEADLINE || !headline.endsWith('.') || /[.?]\s/.test(headline)) return no(`the headline is one sentence of at most ${MAX_HEADLINE} characters`);
  if (!texts.length || texts.length > MAX_SENTENCES || text.length > MAX_TEXT) return no(`one to ${MAX_SENTENCES} sentences, at most ${MAX_TEXT} characters`);

  let last = -1;
  for (const [i, x] of m.sentences.entries()) {
    const t = texts[i]!;
    if (!t.endsWith('.') || t.slice(0, -1).includes('. ')) return no('each entry is one complete sentence');
    const from = x.from.map((id) => facts.get(id));
    if (!from.length || from.some((f) => !f)) return no('every sentence names the facts it rests on, by their ids');
    const first = Math.min(...from.map((f) => f!.at));
    if (first < last) return no('tell the facts in their order');
    last = first;
    const said = from.map((f) => f!.text).join(' ');
    for (const [re, there] of PHASES) if (re.test(t) && !there.test(said)) return no(`“${re.exec(t)![0]}” is not in the facts that sentence names`);
    for (const role of ROLES) if (new RegExp(`\\b${role}s?\\b`, 'i').test(t) && !new RegExp(`\\b${role}s?\\b`, 'i').test(said)) return no(`no ${role} is in the facts that sentence names`);
    for (const n of t.match(NUMBERS) ?? []) if (!new RegExp(`\\b${n}\\b`, 'i').test(said)) return no(`“${n}” is not in the facts that sentence names`);
  }
  for (const f of [headline, text]) {
    const v = checkClaims(f, s);
    if (!v.ok) return v;
  }
  return { ok: true };
}

export const toTelling = (m: ModelTelling): Telling => ({ headline: m.headline.trim(), text: m.sentences.map((x) => x.text.trim()).join(' ') });

function checkClaims(t: string, s: Story): ValidationResult {
  if (/[!*_#`"“”]|\n/.test(t)) return no('plain sentences only, no exclamation marks, quotes or markdown');
  SAN_RE.lastIndex = 0;
  if (SAN_RE.test(t) || /\b[a-h][1-8]\b/i.test(t) || /\d/.test(t)) return no('no moves, squares or digits');
  for (const [what, re] of NEVER) {
    const m = re.exec(t);
    if (m) return no(`“${m[0]}” says something about the ${what} that is not in the facts`);
  }
  for (const [term, re] of TERM_PATTERNS) if (!LICENSED_TERMS.has(term) && re.test(t)) return no(`the facts don't mention “${term}”`);

  const c = claimsOf(s);
  const ended = (...e: Story['end'][]) => e.includes(s.end);
  const mates = s.chapters.some((x) => x.cause?.kind === 'missed-mate' || x.cause?.kind === 'allowed-mate');
  const missed = s.chapters.some((x) => x.cause?.kind === 'missed-mate' || x.cause?.kind === 'missed');
  const wild = s.leadChanges >= 2 || s.chapters.some((x) => x.kind === 'wild');
  const level = !c.led.size || s.chapters.some((x) => [x.start, x.end].some((w) => w >= LEVEL.low && w <= LEVEL.high)) || (s.final >= LEVEL.low && s.final <= LEVEL.high);

  /** Wording, whether the story allows it, and what to say when it doesn't. */
  const claims: [RegExp, boolean, string][] = [
    [/\b(?:check)?mat(?:e|ed|es|ing)\b/i, ended('checkmate') || mates, 'there was no checkmate'],
    [/\b(?:by|with|in|to) (?:a )?(?:check)?mate\b|\b(?:check)?mated\b/i, ended('checkmate'), 'the game did not end in checkmate'],
    [/\bresign\w*|\bconcede\w*|(?<!never )\bgave up\b(?! (?:a|the|your|their|that|some|its|on)\b)|\bthrew in\b/i, ended('resignation'), 'nobody resigned'],
    [/\b(?:clock|flag\w*|out of time|on time|time trouble|time pressure|time ran out)\b/i, ended('time'), 'it was not decided on time'],
    [/\bstalemate\b/i, ended('stalemate'), 'there was no stalemate'],
    [/\brepeti\w*|\brepeat\w*/i, ended('repetition'), 'there was no repetition'],
    [/\bagree\w*/i, ended('agreement'), 'no draw was agreed'],
    [/\bdraw(?:n|s)?\b|\bhalf a point\b|\bpoints? (?:was |were )?(?:shared|split)\b/i, !c.winner, 'the game was not drawn'],
    [/\bvictory\b/i, !!c.winner, 'nobody won'],
    [COMEBACK, c.back.size > 0, 'nobody came back from losing'],
    [/\b(?:changed hands|traded (?:the lead|leads)|back and forth|back-and-forth|see-?saw\w*|swings|traded|ups and downs|wild)\b/i, wild, 'the lead did not go back and forth'],
    [/\b(?:several|many|again and again|repeatedly|numerous|multiple)\b/i, s.leadChanges >= 4 || s.chapters.some((x) => x.kind !== 'quiet' && x.ply === undefined), 'nothing happened that often'],
    [/\b(?:never looked back|stayed ahead|stayed in front|to the end|kept (?:it|the lead|control)|from there|from then|held on(?! until)|rest of the|never let go)\b/i, !!s.held, 'the lead was not held for long'],
    [/\b(?:mistakes?|errors?|blunder\w*|missteps?|big|costl(?:y|iest)|serious|huge|massive|critical|decisive)\b/i, c.slips.length > 0, 'no single big mistake was made'],
    [/\b(?:captur\w*|taken|grab\w*|snatch\w*|picked up|material|piece)\b/i, c.lost.length > 0, 'no piece was lost'],
    [/\b(?:level|even(?! (?:though|so|if|then|bigger|better|more|further|larger|worse)\b)|neither (?:of you|side|player)|balanced|equal\w*|neck and neck|nothing between|close|tight)\b/i, level, 'the game is not said to have been level'],
    [/\b(?:short|long)\b/i, false, 'nothing is known about the length of the game'],
    [/\bmiss(?:ed|es|ing)?\b/i, missed, 'nothing was missed'],
  ];
  for (const [re, ok, why] of claims) if (!ok && re.test(t)) return no(why);
  if (/\bnever (?:really )?(?:in trouble|behind|losing)\b/i.test(t) && s.result === 'win' && s.low < LEVEL.low) return no('the winner was in trouble at some point');
  return sides(t, c);
}

/** Whatever is said of a side must be true of that side. */
function sides(t: string, f: Claims): ValidationResult {
  const color = (name: string): Color | undefined => {
    const n = name.toLowerCase() === 'they' ? 'your opponent' : name.toLowerCase();
    return n === f.white.toLowerCase() ? 'w' : n === f.black.toLowerCase() ? 'b' : undefined;
  };
  const w = f.winner;
  const you = color('you');
  const them = (c: Color): Color => (c === 'w' ? 'b' : 'w');
  const name = (c: Color) => (c === 'w' ? f.white : f.black);
  const slipped = (c: Color) => f.slips.some((s) => s.by === c);
  const lost = (c: Color, role: string) => f.lost.some((s) => s.by === c && s.piece === role.toLowerCase());
  const led = (c: Color) => f.led.has(c);

  // "cost Black a knight", "a mistake by Black", "handed Black the lead": the side comes after.
  const after: [string, (c: Color) => boolean, string][] = [
    [`\\bcost(?:s|ing)?\\s+${NAMED}`, slipped, 'did not lose anything'],
    [`\\b(?:mistakes?|slips?|slip-?ups?|errors?|missteps?|blunders?)\\s+(?:by|from)\\s+${NAMED}`, slipped, 'did not make a big mistake'],
    [`\\b(?:gave|gives?|giving|hand(?:ed|s|ing)|gift(?:ed|s)?|put(?:ting)?)\\s+${NAMED}(?= (?:\\w+ ){0,3}(?:${LED.source}))`, led, 'was not given the lead'],
    [`\\b(?:lead|edge|advantage|upper hand|control)(?: right| straight)?(?: back)? to\\s+${NAMED}`, led, 'was not given the lead'],
  ];
  for (const [re, ok, why] of after) {
    for (const m of t.matchAll(new RegExp(re, 'gi'))) {
      const c = color(m[1]!);
      if (!c || !ok(c)) return no(`${m[1]} ${why}`);
    }
  }
  for (const m of t.matchAll(new RegExp(`\\bcost(?:s|ing)?\\s+(your opponent|you|white|black)\\s+${A}\\s+${PIECE}`, 'gi'))) {
    const c = color(m[1]!);
    if (!c || !lost(c, m[2]!)) return no(`${m[1]} did not lose a ${m[2]}`);
  }
  for (const m of t.matchAll(new RegExp(`\\b(your|their|his|her)\\s+${PIECE}`, 'gi'))) {
    const c = m[1]!.toLowerCase() === 'your' ? you : color('they');
    if (c && !lost(c, m[2]!)) return no(`${name(c)} did not lose a ${m[2]}`);
  }
  if (/\b(?:mistakes?|slips?|errors?|blunders?) of yours\b|\byour (?:own )?(?:big )?(?:mistakes?|slips?|slip-?ups?|errors?|blunders?)\b/i.test(t) && !(you && slipped(you))) return no('you did not make a big mistake');

  // "Neither of you was ahead" is about nobody in particular; whether it is true was looked at above.
  for (const sentence of t.replace(/\bneither (?:of you|side|player)\b[^.,;]*/gi, '').split(/(?<=\.)\s+/)) {
    let prev: Color | undefined;
    for (const clause of sentence.split(/[,;:]|\b(?:and|but|while|as|after|when|until|before|because|so|which|then|once|though|although|with)\b/i)) {
      const said = [...clause.matchAll(SIDE)].map((m) => ({ at: m.index, c: color(m[0]), name: m[0] }));
      if (said.some((x) => !x.c && x.name.toLowerCase() !== 'they')) return no(`the players are ${f.white} and ${f.black}`);
      // "…, and never looked back" goes on about the side before it.
      const goesOn = !said.length && /^\s*(?:never|stayed|kept|won|lost|losing|held|resigned|ran|took|taking|went|finish\w*|gave|dropp\w*)\b/i.test(clause) ? prev : undefined;
      /** The sides some wording in this clause is about, with what it matched. */
      const about = (re: RegExp) =>
        [...clause.matchAll(new RegExp(re.source, 'gi'))].flatMap((m) => {
          if (/^\s+(?:by|from|of yours)\b/i.test(clause.slice(m.index + m[0].length))) return [];
          const c = said.filter((x) => x.at < m.index).at(-1)?.c ?? goesOn;
          return c ? [{ c, m }] : [];
        });
      // "Missed a sure win" is no win; "had it won" and "let a win slip" are only of a side that was ahead.
      for (const { c, m } of about(WON)) {
        const before = clause.slice(0, m.index);
        if (c !== w && !/\b(?:miss\w*|chance)\b/i.test(before) && !(/\b(?:had|let|threw)\b/i.test(before) && led(c))) return no(`${name(c)} did not win`);
      }
      for (const { c, m } of about(LOST)) if ((!w || c === w) && !/\b(?:nearly|almost)\s+$/i.test(clause.slice(0, m.index))) return no(`${name(c)} did not lose`);
      for (const { c, m } of about(SLIPPED)) if (!slipped(c) && !(/^slip/i.test(m[0]) && f.slid.has(c))) return no(`${name(c)} did not make a big mistake`);
      for (const { c } of about(COMEBACK)) if (!f.back.has(c)) return no(`${name(c)} did not come back from losing`);
      for (const { c } of about(LED)) if (!led(c)) return no(`${name(c)} was never clearly ahead`);
      for (const { c, m } of about(TRAILED)) if (!led(them(c)) && !(/\bnever\s+$/i.test(clause.slice(0, m.index)) || /\bnever (?:really )?in trouble$/i.test(clause.slice(0, m.index + m[0].length)))) return no(`${name(c)} was never behind`);
      for (const { c, m } of about(new RegExp(`\\b${LET_GO} ${A} ${PIECE}`))) if (!lost(c, m[1]!)) return no(`${name(c)} did not lose a ${m[1]}`);
      for (const { c, m } of about(new RegExp(`\\b${GAINED} ${A} ${PIECE}`))) if (!lost(them(c), m[1]!)) return no(`${name(c)} did not win a ${m[1]}`);
      // Missing a checkmate is one side's doing too.
      for (const { c } of about(/\bmiss(?:ed|es|ing)?\b[^,;]*mate\b/i)) if (!f.slips.some((e) => e.by === c && e.missedMate)) return no(`${name(c)} did not miss a checkmate`);
      // Whoever acts in this clause, not whoever something was done to: "handed the lead back to you".
      const actor = said.find((x) => !/\b(?:by|from|to|put|gave|giving|hand(?:ed|ing)|cost|let)\s+$/i.test(clause.slice(0, x.at)));
      prev = (actor ?? said.at(-1))?.c ?? prev;
    }
  }
  return { ok: true };
}
