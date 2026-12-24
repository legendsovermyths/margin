import { SAN_RE, TERM_PATTERNS, type ValidationResult } from '../explain/validate';
import type { Color } from '../types';
import type { RecapFacts } from './recap';

/**
 * Decides whether a model's wording of a recap may be shown. It may name no
 * move or square, claim only what the facts say, and never credit the wrong
 * player. When in doubt it says no: the plain wording is always there.
 */
const MAX_LENGTH = 340;

/** Claims these facts never support, however they are put. */
const NEVER: [string, RegExp][] = [
  ['chess idea', /\b(?:attack\w*|king|castl\w*|kingside|queenside|cent(?:er|re)|gambit|theory|strateg\w*|plan\w*|combination\w*|tactic\w*|calculat\w*|sacrific\w*|promot\w*|exchange\w*|trad(?:e|es|ed|ing)|initiative|tempo|position(?:al|ally)|structure)\b/i],
  ['pace', /\b(?:quick\w*|swift\w*|rapid\w*|brief\w*|short|long|slow\w*|gradual\w*|steadi\w*|immediate\w*|instant\w*|right away|at once|suddenly|marathon|grind\w*|ground)\b/i],
  ['margin', /\b(?:eas(?:y|ily)|comfortabl\w*|dominat\w*|crush\w*|one-sided|effortless\w*|narrow\w*|barely|nail-?biter|flawless\w*|perfect\w*|brillian\w*|convincing\w*|dominant|overwhelm\w*)\b/i],
  ['state of mind', /\b(?:careless\w*|nerv\w*|panic\w*|greed\w*|confiden\w*|lazy|tired|hesitat\w*|overlook\w*|forgot\w*|frustrat\w*|lucky|luck|deserved\w*)\b/i],
  ['size of the mistake', /\b(?:blunder\w*|inaccura\w*|huge|massive|terrible|awful|horrible|tiny|small|slight\w*|minor|serious|costl(?:y|iest)|single|only|critical|decisive|fatal)\b/i],
];
const LICENSED_TERMS = new Set(['mate', 'draw', 'stalemate']);

const SIDE = /\b(?:your opponent|you|they|white|black)\b/gi;
/** Only the winner. */
const WON = /\b(?:won|win|wins|victory|never looked back|sealed|closed (?:it|the game) out|stayed (?:ahead|in front)|held on|kept (?:it|the lead|control)|didn['’]t let go|deliver\w*|to the end|capitali[sz]\w*|convert\w*|punish\w*|pounc\w*|finish\w*)\b/i;
/** Only the loser. */
const LOST = /\b(?:lost|lose|loses|losing it|resign\w*|ran out|left the game|walked away|mistakes?|slip(?:s|ped)?(?! away)(?: up)?|errors?|went wrong|stumbl\w*|collapse\w*|fell apart)\b/i;
/** Only a side that was ahead at some point. */
const LED = /\b(?:ahead|better|in front|on top|upper hand|in control|control|took over|advantage|winning|edge|lead|led)\b/i;
/** Only a side whose opponent was ahead at some point. */
const TRAILED = /\b(?:behind|worse|losing|in trouble|struggl\w*|under pressure|on the back foot|trail\w*|back from)\b/i;

const no = (reason: string): ValidationResult => ({ ok: false, reason });

export function checkRecap(text: string, f: RecapFacts): ValidationResult {
  const t = text.trim();
  if (!t || t.length > MAX_LENGTH) return no(`must be 1 to ${MAX_LENGTH} characters`);
  if (/[!*_#`"“”]|\n/.test(t)) return no('plain sentences only, no exclamation marks, quotes or markdown');
  const sentences = t.split(/(?<=[.?])\s+/);
  if (sentences.length > 3 || !t.endsWith('.')) return no('two or three complete sentences');
  SAN_RE.lastIndex = 0;
  if (SAN_RE.test(t) || /\b[a-h][1-8]\b/i.test(t) || /\d/.test(t)) return no('no moves, squares or digits');

  for (const [what, re] of NEVER) {
    const m = re.exec(t);
    if (m) return no(`“${m[0]}” says something about the ${what} that is not in the facts`);
  }
  for (const [term, re] of TERM_PATTERNS) if (!LICENSED_TERMS.has(term) && re.test(t)) return no(`the facts don't mention “${term}”`);

  const turn = f.turn;
  const need = (re: RegExp, ok: boolean, what: string) => (!ok && re.test(t) ? no(what) : undefined);
  const w = f.winner;
  const ended = (...e: RecapFacts['end'][]) => e.includes(f.end);
  const failed =
    need(/\b(?:check)?mat(?:e|ed|es|ing)\b/i, ended('checkmate') || !!turn?.mate, 'there was no checkmate') ??
    need(/\bresign\w*|\bconcede\w*|\bgave up\b|\bthrew in\b/i, ended('resignation'), 'nobody resigned') ??
    need(/\b(?:clock|flag\w*|out of time|on time|time trouble|time pressure|time ran out)\b/i, ended('time'), 'it was not decided on time') ??
    need(/\bstalemate\b/i, ended('stalemate'), 'there was no stalemate') ??
    need(/\brepeti\w*|\brepeat\w*/i, ended('repetition'), 'there was no repetition') ??
    need(/\bagree\w*/i, ended('agreement'), 'no draw was agreed') ??
    need(/\bdraw(?:n|s)?\b|\bhalf a point\b|\bpoints? (?:was |were )?(?:shared|split)\b/i, !w, 'the game was not drawn') ??
    need(/\b(?:won|victory|win)\b/i, !!w, 'nobody won') ??
    need(/\b(?:come ?back|came back|fought back|turned (?:it|things|the tables) around|recover\w*|rall(?:y|ied))\b/i, !!f.comeback, 'the winner was never losing') ??
    need(/\b(?:back and forth|back-and-forth|see-?saw\w*|swung|swings?|changed hands|traded (?:leads|blows)|ups and downs)\b/i, !!f.swings, 'the lead did not go back and forth') ??
    need(/\b(?:several|many|again and again|repeatedly|numerous|multiple)\b/i, f.swings === 'many', 'the lead did not change that often') ??
    need(/\b(?:never looked back|stayed ahead|stayed in front|to the end|kept (?:it|the lead|control)|from there|from then|held on|rest of the)\b/i, !!turn?.held, 'the lead was not held for long') ??
    need(/\b(?:mistakes?|slip(?:s|ped)?(?! away)(?: up)?|errors?|went wrong|misstep|stumble\w*)\b/i, !!turn?.slip, 'no mistake turned the game') ??
    need(/\b(?:captur\w*|took (?:a|your|their|the (?!lead|advantage|upper|game|point|win|edge)) ?\w+|taken|grab\w*|snatch\w*|picked up|material|piece)\b/i, !!turn?.lost, 'no piece was lost at the turning point') ??
    need(/\bopening\b|\bearly\b|\bfrom the start\b|\bstart(?:ed)?\b/i, f.opening !== undefined || turn?.phase === 'opening', 'nothing is known about the opening') ??
    need(/\bmiddle ?game\b/i, turn?.phase === 'middlegame', 'the turning point was not in the middlegame') ??
    need(/\bend ?game\b|\blate\b/i, turn?.phase === 'endgame', 'the turning point was not in the endgame') ??
    need(/\b(?:level|even|balanced|equal\w*|neck and neck|close|tight)\b/i, f.opening === 'level' || f.stood === 'level' || !f.led.length, 'the game is not said to have been level') ??
    need(/\bearly\b/i, turn?.phase === 'opening' || f.opening !== undefined, 'nothing is known about the early game');
  if (failed) return failed;

  for (const role of ['pawn', 'knight', 'bishop', 'rook', 'queen'] as const) {
    if (new RegExp(String.raw`\b${role}s?\b`, 'i').test(t) && turn?.lost !== role) return no(`no ${role} was lost at the turning point`);
  }
  if (/\b(?:twice|two|three|four|five|six|seven|eight|nine|ten|dozen\w*)\b/i.test(t)) return no('no numbers, not even in words');
  return sides(t, f);
}

/** Whatever is said of a side must be true of that side. */
function sides(t: string, f: RecapFacts): ValidationResult {
  const color = (name: string): Color | undefined => {
    const n = name.toLowerCase() === 'they' ? 'your opponent' : name.toLowerCase();
    return n === f.white.toLowerCase() ? 'w' : n === f.black.toLowerCase() ? 'b' : undefined;
  };
  const w = f.winner;
  const them = (c: Color): Color => (c === 'w' ? 'b' : 'w');
  const name = (c: Color) => (c === 'w' ? f.white : f.black);
  const loser = (c: Color) => !!w && c !== w;

  // "cost Black a knight", "a mistake by Black", "handed Black the lead": the side comes after.
  const named = String.raw`(your opponent|you|white|black)\b`;
  for (const [re, ok, why] of [
    [String.raw`\bcost(?:s|ing)?\s+${named}`, loser, 'did not lose anything'],
    [String.raw`\b(?:mistakes?|slips?|slip-?up|errors?|misstep)\s+(?:by|from)\s+${named}`, loser, 'did not make the mistake'],
    [String.raw`\b(?:gave|gives?|hand(?:ed|s|ing)|gift(?:ed|s)?)\s+${named}`, (c: Color) => c === w, 'was not given the game'],
  ] as const) {
    for (const m of t.matchAll(new RegExp(re, 'gi'))) {
      const c = color(m[1]!);
      if (!c || !ok(c)) return no(`${m[1]} ${why}`);
    }
  }
  const yours = /\b(?:mistakes?|slips?|errors?) of yours\b|\byour (?:own )?(?:mistakes?|slips?|slip-?up|errors?)\b/i.exec(t);
  if (yours && !loser(color('you') ?? w!)) return no('you did not make the mistake');

  for (const sentence of t.split(/(?<=\.)\s+/)) {
    let prev: Color | undefined;
    for (const clause of sentence.split(/[,;:]|\b(?:and|but|while|as|after|when|until|before|because|so|which|then|once|though|although|with)\b/i)) {
      const sides = [...clause.matchAll(SIDE)].map((m) => ({ at: m.index, c: color(m[0]), name: m[0] }));
      const stranger = sides.find((x) => !x.c && x.name.toLowerCase() !== 'they');
      if (stranger) return no(`the players are ${f.white} and ${f.black}`);
      // "…, and never looked back" goes on about the side before it.
      const goesOn = !sides.length && /^\s*(?:never|stayed|kept|won|lost|held|resigned|ran|took|went)\b/i.test(clause) ? prev : undefined;
      const of = (re: RegExp) =>
        [...clause.matchAll(new RegExp(re.source, 'gi'))].flatMap((m) => {
          if (/^\s+(?:by|from|of yours)\b/i.test(clause.slice(m.index + m[0].length))) return [];
          return sides.filter((x) => x.at < m.index).at(-1)?.c ?? goesOn ?? [];
        });
      for (const c of of(WON)) if (c !== w) return no(`${name(c)} did not win`);
      for (const c of of(LOST)) if (!loser(c)) return no(`${name(c)} did not lose, and did not make the mistake`);
      for (const c of of(LED)) if (!f.led.includes(c)) return no(`${name(c)} was never clearly ahead`);
      for (const c of of(TRAILED)) if (!f.led.includes(them(c))) return no(`${name(c)} was never behind`);
      prev = sides.at(-1)?.c ?? prev;
    }
  }
  const owned = /\b(your|their|his|her)\s+(?:pawn|knight|bishop|rook|queen)\b/i.exec(t);
  if (owned && w && (owned[1]!.toLowerCase() === 'your') !== (name(them(w)) === 'you')) return no('the lost piece belongs to the other side');
  return { ok: true };
}
