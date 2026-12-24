import { SAN_RE, TERM_PATTERNS, type ValidationResult } from '../explain/validate';
import type { Color } from '../types';
import type { PieceName, RecapFacts } from './recap';

/**
 * Decides whether a model's telling of a game may be shown. It may name no
 * move or square, claim only what the facts say, and never credit the wrong
 * player. When in doubt it says no: the plain wording is always there.
 */
const MAX_LENGTH = 340;

/** Claims these facts never support, however they are put. */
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
const WON = new RegExp(`\\b(?:won(?! ${A} ${PIECE})|win|wins|victory|never looked back|sealed|closed (?:it|the game) out|stayed (?:ahead|in front)|held on|kept (?:it|the lead|control)|(?:didn['’]t|never) let go|deliver\\w*|to the end|capitali[sz]\\w*|convert\\w*|finish\\w*)\\b`, 'i');
/** Only the loser. What was lost, and whose mistake it was, are looked at on their own. */
const LOST = new RegExp(`\\b(?:lost(?! (?:${A}|that|control|ground)\\b)|lost (?:the|this|that) game|lose|loses|resign\\w*|ran out|left the game|walked away|collapse\\w*|fell apart)\\b`, 'i');
/** Only a side that made one of the big mistakes. */
const SLIPPED = /\b(?:mistakes?|slip(?:s|ped)?(?! away)(?: up)?|errors?|went wrong|missteps?|stumbl\w*|blunder\w*)\b/i;
/** Only a side that was ahead at some point. */
const LED = /\b(?:ahead|better|in front|on top|upper hand|in control|control|took over|advantage|winning|edge|lead|led)\b(?! (?:right |straight )?(?:back )?to (?:your opponent|you|white|black)\b)/i;
/** Only a side whose opponent was ahead at some point. */
const TRAILED = new RegExp(`\\b(?:behind|worse|losing(?! (?:${A}|that|control|ground)\\b)|in trouble|struggl\\w*|under pressure|on the back foot|trail\\w*|back from)\\b`, 'i');
const LET_GO = '(?:lost|losing|dropp\\w*|gave (?:up|away)|let go of)';
const GAINED = '(?:won|winning|took|taking|captur\\w*|grabb\\w*|picked up|snatch\\w*)';

const no = (reason: string): ValidationResult => ({ ok: false, reason });

interface Slip {
  by: Color;
  lost?: PieceName;
}

export function checkRecap(text: string, f: RecapFacts): ValidationResult {
  const t = text.trim();
  if (!t || t.length > MAX_LENGTH) return no(`must be 1 to ${MAX_LENGTH} characters`);
  if (/[!*_#`"“”]|\n/.test(t)) return no('plain sentences only, no exclamation marks, quotes or markdown');
  if (t.split(/(?<=[.?])\s+/).length > 3 || !t.endsWith('.')) return no('two or three complete sentences');
  SAN_RE.lastIndex = 0;
  if (SAN_RE.test(t) || /\b[a-h][1-8]\b/i.test(t) || /\d/.test(t)) return no('no moves, squares or digits');
  if (/\b(?:twice|two|three|four|five|six|seven|eight|nine|ten|dozen\w*)\b/i.test(t)) return no('no numbers, not even in words');

  for (const [what, re] of NEVER) {
    const m = re.exec(t);
    if (m) return no(`“${m[0]}” says something about the ${what} that is not in the facts`);
  }
  for (const [term, re] of TERM_PATTERNS) if (!LICENSED_TERMS.has(term) && re.test(t)) return no(`the facts don't mention “${term}”`);

  const { turn, events, winner: w } = f;
  const slips: (Slip & { phase: string })[] = [...events];
  if (w && turn?.slip) slips.push({ by: w === 'w' ? 'b' : 'w', phase: turn.phase, lost: turn.lost });
  const phases = new Set([...slips.map((s) => s.phase), ...(turn ? [turn.phase] : [])]);
  const ended = (...e: RecapFacts['end'][]) => e.includes(f.end);
  const missedMate = events.some((e) => e.missedMate);
  /** How often the big mistakes went from one player to the other. */
  const turns = events.filter((e, i) => i > 0 && e.by !== events[i - 1]!.by).length;

  /** Wording, whether the facts allow it, and what to say when they don't. */
  const claims: [RegExp, boolean, string][] = [
    [/\b(?:check)?mat(?:e|ed|es|ing)\b/i, ended('checkmate') || missedMate || !!turn?.mate || events.some((e) => e.allowedMate), 'there was no checkmate'],
    [/\b(?:by|with|in|to) (?:a )?(?:check)?mate\b|\b(?:check)?mated\b/i, ended('checkmate'), 'the game did not end in checkmate'],
    [/\bresign\w*|\bconcede\w*|(?<!never )\bgave up\b(?! (?:a|the|your|their|that|some|its|on)\b)|\bthrew in\b/i, ended('resignation'), 'nobody resigned'],
    [/\b(?:clock|flag\w*|out of time|on time|time trouble|time pressure|time ran out)\b/i, ended('time'), 'it was not decided on time'],
    [/\bstalemate\b/i, ended('stalemate'), 'there was no stalemate'],
    [/\brepeti\w*|\brepeat\w*/i, ended('repetition'), 'there was no repetition'],
    [/\bagree\w*/i, ended('agreement'), 'no draw was agreed'],
    [/\bdraw(?:n|s)?\b|\bhalf a point\b|\bpoints? (?:was |were )?(?:shared|split)\b/i, !w, 'the game was not drawn'],
    [/\b(?:victory|win)\b/i, !!w, 'nobody won'],
    [/\b(?:come ?back|came back|fought back|turned (?:it|things|the tables) around|recover\w*|rall(?:y|ied))\b/i, !!f.comeback, 'the winner was never losing'],
    [/\b(?:changed hands|traded (?:the lead|leads))\b/i, !!f.swings, 'the lead did not change hands more than once'],
    [/\b(?:back and forth|back-and-forth|see-?saw\w*|swings|traded|ups and downs)\b/i, !!f.swings || turns >= 2, 'the lead did not go back and forth'],
    [/\b(?:several|many|again and again|repeatedly|numerous|multiple)\b/i, f.swings === 'many', 'the lead did not change that often'],
    [/\b(?:never looked back|stayed ahead|stayed in front|to the end|kept (?:it|the lead|control)|from there|from then|held on|rest of the|never let go)\b/i, !!turn?.held, 'the lead was not held for long'],
    [new RegExp(`${SLIPPED.source}|\\b(?:big|costl(?:y|iest)|serious|huge|massive|critical|decisive)\\b`, 'i'), slips.length > 0, 'no big mistake was made'],
    [/\b(?:captur\w*|taken|grab\w*|snatch\w*|picked up|material|piece)\b/i, slips.some((s) => s.lost), 'no piece was lost for nothing'],
    [/\bopening\b|\bearly\b|\bstart(?:ed)?\b/i, f.opening !== undefined || phases.has('opening'), 'nothing is known about the opening'],
    [/\bmiddle ?game\b/i, phases.has('middlegame'), 'nothing is known about the middlegame'],
    [/\bend ?game\b|\blate\b/i, phases.has('endgame'), 'nothing is known about the endgame'],
    [/\b(?:level|even(?! (?:though|so|if|then|bigger|better|more|further|larger|worse)\b)|neither (?:of you|side|player)|balanced|equal\w*|neck and neck|nothing between|close|tight)\b/i, f.opening === 'level' || f.stood === 'level' || !f.led.length, 'the game is not said to have been level'],
    [/\bshort\b/i, f.length === 'short', 'it was not a short game'],
    [/\blong\b/i, f.length === 'long', 'it was not a long game'],
    [/\bmiss(?:ed|es|ing)?\b/i, missedMate, 'no forced checkmate was missed'],
  ];
  for (const [re, ok, why] of claims) if (!ok && re.test(t)) return no(why);
  for (const role of ROLES) if (new RegExp(`\\b${role}s?\\b`, 'i').test(t) && !slips.some((s) => s.lost === role)) return no(`no ${role} was lost for nothing`);
  return sides(t, f, slips);
}

/** Whatever is said of a side must be true of that side. */
function sides(t: string, f: RecapFacts, slips: readonly Slip[]): ValidationResult {
  const color = (name: string): Color | undefined => {
    const n = name.toLowerCase() === 'they' ? 'your opponent' : name.toLowerCase();
    return n === f.white.toLowerCase() ? 'w' : n === f.black.toLowerCase() ? 'b' : undefined;
  };
  const w = f.winner;
  const you = color('you');
  const them = (c: Color): Color => (c === 'w' ? 'b' : 'w');
  const name = (c: Color) => (c === 'w' ? f.white : f.black);
  const slipped = (c: Color) => slips.some((s) => s.by === c);
  const lost = (c: Color, role: string) => slips.some((s) => s.by === c && s.lost === role.toLowerCase());
  const led = (c: Color) => f.led.includes(c);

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
      // "Missed a sure win" is no win.
      for (const { c, m } of about(WON)) if (c !== w && !/\b(?:miss\w*|chance)\b/i.test(clause.slice(0, m.index))) return no(`${name(c)} did not win`);
      for (const { c } of about(LOST)) if (!w || c === w) return no(`${name(c)} did not lose`);
      for (const { c } of about(SLIPPED)) if (!slipped(c)) return no(`${name(c)} did not make a big mistake`);
      for (const { c } of about(LED)) if (!led(c)) return no(`${name(c)} was never clearly ahead`);
      for (const { c } of about(TRAILED)) if (!led(them(c))) return no(`${name(c)} was never behind`);
      for (const { c, m } of about(new RegExp(`\\b${LET_GO} ${A} ${PIECE}`))) if (!lost(c, m[1]!)) return no(`${name(c)} did not lose a ${m[1]}`);
      for (const { c, m } of about(new RegExp(`\\b${GAINED} ${A} ${PIECE}`))) if (!lost(them(c), m[1]!)) return no(`${name(c)} did not win a ${m[1]}`);
      // Missing a checkmate is one side's doing too.
      for (const { c } of about(/\bmiss(?:ed|es|ing)?\b/i)) if (!f.events.some((e) => e.by === c && e.missedMate)) return no(`${name(c)} did not miss a checkmate`);
      // Whoever acts in this clause, not whoever something was done to: "handed the lead back to you".
      const actor = said.find((x) => !/\b(?:by|from|to|put|gave|giving|hand(?:ed|ing)|cost|let)\s+$/i.test(clause.slice(0, x.at)));
      prev = (actor ?? said.at(-1))?.c ?? prev;
    }
  }
  return { ok: true };
}
