import type { Color } from '../types';
import { LEVEL, type Chapter, type Pieces, type PieceName, type Story } from './story';

/**
 * A story in words. The summary names no move, square or move number: a
 * chapter is opened by tapping it. Margin's own wording is used as it is, and
 * is also what a language model is given to tell more freely (check.ts decides
 * whether that is shown).
 */
export interface Telling {
  headline: string;
  text: string;
}

export interface ChapterRow {
  id: string;
  title: string;
  /** "Endgame. No single blunder." */
  detail: string;
  /** "11% to 57%". */
  chances: string;
  /** Position to open. */
  at: number;
  tone: 'up' | 'down' | 'even';
}

export interface StoryRow {
  id: 'good' | 'cost' | 'clock';
  label: string;
  text: string;
  at?: number;
}

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const teller = (s: Pick<Story, 'mine' | 'side'>) => (s.mine ? 'you' : s.side === 'w' ? 'White' : 'Black');
export const rival = (s: Pick<Story, 'mine' | 'side'>) => (s.mine ? 'your opponent' : other(s.side) === 'w' ? 'White' : 'Black');
const were = (name: string) => `${name} ${name === 'you' ? 'were' : 'was'}`;

const NUMBER = ['no', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
/** "a rook and two pawns". */
export function piecesText(p: Pieces): string {
  const order: PieceName[] = ['queen', 'rook', 'bishop', 'knight', 'pawn'];
  const some = order.filter((r) => p[r]);
  return some.map((r) => `${NUMBER[p[r]!] ?? String(p[r])} ${r}${p[r]! > 1 ? 's' : ''}`).join(' and ');
}

const WINNING = 80;
const AHEAD = 65;
const isLevel = (w: number) => w >= LEVEL.low && w <= LEVEL.high;

/** How the teller stood, as a clause: "you were winning". */
function stood(s: Story, end: number): string {
  const [S, O] = [teller(s), rival(s)];
  if (isLevel(end)) return 'it was level';
  return end >= WINNING ? `${were(S)} winning` : end > LEVEL.high ? `${were(S)} better` : end <= 100 - WINNING ? `${were(O)} winning` : `${were(O)} better`;
}

/** What one move did, as a clause about the side that played it; undefined when the review has no plain reason. */
function mistake(c: Chapter, by: string, to: string): string | undefined {
  switch (c.cause?.kind) {
    case 'missed-mate':
      return `${by} missed a forced checkmate`;
    case 'allowed-mate':
      return `${by} let ${to} force checkmate`;
    case 'lost':
      return `${by} lost a ${c.cause.piece} for nothing`;
    case 'left':
      return `${by} left a ${c.cause.piece} to be taken`;
    case 'missed':
      return `${by} missed the chance to win a ${c.cause.piece}`;
    default:
      return undefined;
  }
}

/** "one mistake of yours"; only "one move" when the review lets it off. */
const oneBy = (c: Chapter, by: string) => `one ${c.mistakes ? 'mistake' : 'move'} ${by === 'you' ? 'of yours' : `by ${by}`}`;

/** A turn that one move brought about. `before` and `after` are the chances of the side that gained by it. */
function oneMove(c: Chapter, by: string, to: string, before: number, after: number, seed: number): string {
  const why = mistake(c, by, to);
  const slip = oneBy(c, by);
  if (c.straightBack) {
    if (!why) return after - before >= 35 || after >= WINNING ? `${by} gave it straight back` : `${by} gave some of it back`;
    // A mate that was allowed needs no telling who was winning then.
    return c.cause?.kind === 'allowed-mate' ? why : `${why}${after >= WINNING ? `, and ${were(to)} winning` : isLevel(after) ? ', and it was level' : ''}`;
  }
  const after80 = after >= WINNING;
  if (why) return c.cause?.kind === 'allowed-mate' ? why : `${why}, and ${after80 ? `${were(to)} winning` : isLevel(after) ? 'it was level' : after > LEVEL.high ? `${were(to)} better` : `${to} got back into it`}`;
  if (before <= 100 - WINNING && after80) return `${slip} turned the game on its head`;
  if (before < LEVEL.low) return after > LEVEL.high ? `${slip} put ${to} in front` : `${slip} let ${to} back into it`;
  return after80 ? (seed % 2 ? `${slip} put ${to} well ahead` : `${slip} left ${to} winning`) : `${slip} put ${to} in front`;
}

/** One chapter as a clause, without a capital or a full stop. */
function clause(s: Story, c: Chapter, seed: number): string {
  const [S, O] = [teller(s), rival(s)];
  const pick = <T,>(...xs: T[]): T => xs[seed % xs.length]!;
  const along = (p: Pieces | undefined, verb: string) => (p ? `, ${verb} ${piecesText(p)} along the way` : '');
  if (c.kind === 'quiet') {
    const whole = s.chapters.length === 1;
    if (isLevel(c.end)) return whole ? 'neither side ever got far ahead' : pick('it was level early on', 'neither side had much early on');
    const [good, material] = c.end > 50 ? [S, c.won] : [O, c.lost];
    return `${were(good)} ${c.end >= WINNING || c.end <= 100 - WINNING ? 'well ahead' : 'a little better'} ${whole ? 'from start to finish' : 'early on'}${material ? `, ${piecesText(material)} up` : ''}`;
  }
  if (c.kind === 'wild') return `both sides made big mistakes in turn, and when it settled ${stood(s, c.end)}`;
  if (c.kind === 'rise') {
    if (c.ply !== undefined) return oneMove(c, O, S, c.start, c.end, seed);
    if (c.start <= 30) return `${S} fought back from ${c.start <= 15 ? 'nearly lost' : 'a bad position'} to ${isLevel(c.end) ? 'level' : c.end >= WINNING ? 'winning' : 'better'}${along(c.won, 'winning')}`;
    if (c.mistakes) return `${c.mistakes > 1 ? 'mistakes' : 'a mistake'} by ${O} ${c.end >= AHEAD ? `let ${S} take over` : `let ${S} back into it`}${along(c.won, 'winning')}`;
    return `${S} ${c.end >= AHEAD ? pick('took over bit by bit', 'got on top a little at a time') : 'got back to level a little at a time'}${along(c.won, 'winning')}`;
  }
  if (c.ply !== undefined) return oneMove(c, S, O, 100 - c.start, 100 - c.end, seed);
  const what = c.start >= AHEAD ? (c.end >= LEVEL.low ? 'most of the lead' : 'the lead') : 'the game';
  const how = c.mistakes
    ? c.mistakes > 1 ? `with ${NUMBER[c.mistakes] ?? 'several'} mistakes` : 'with one mistake and some smaller slips'
    : `over ${c.moves > 2 ? 'several' : 'a couple of'} moves${c.gradual ? ', none of them a big mistake by itself' : ''}`;
  return `${S} let ${what} slip ${how}${along(c.lost, 'losing')}${c.promoted ? `, and ${O === 'your opponent' ? 'a pawn of theirs' : `a pawn of ${O}'s`} got all the way through` : ''}`;
}

/** The chapters as facts, one sentence each, with the id a model has to refer to. */
export function storyFacts(s: Story): { id: string; text: string }[] {
  const facts = s.chapters.map((c, i) => ({ id: c.id, text: `${c.kind === 'quiet' ? '' : `In the ${c.phase}, `}${clause(s, c, i)}.` })).map((f) => ({ ...f, text: cap(f.text) }));
  return [...facts, { id: 'end', text: endFact(s) }];
}

/** How it ended, and what the position said about it. */
function endFact(s: Story): string {
  const [S, O] = [teller(s), rival(s)];
  if (s.result === 'draw') {
    const how = { stalemate: ' by stalemate', repetition: ' by repetition', agreement: ' by agreement' }[s.end as string] ?? '';
    return `The game ended in a draw${how}.`;
  }
  const [W, L] = s.result === 'win' ? [S, O] : [O, S];
  // Said of the loser's chances, when the game ended off the board.
  const left = s.result === 'win' ? 100 - s.final : s.final;
  const though = left > LEVEL.high ? ` while ${were(L)} ${left >= WINNING ? 'winning' : 'better'}` : left >= LEVEL.low ? ' while it was level' : '';
  switch (s.end) {
    case 'checkmate':
      return `${cap(W)} won by checkmate.`;
    case 'resignation':
      return `${cap(L)} resigned${though}.`;
    case 'time':
      return `${cap(L)} ran out of time${though}.`;
    case 'abandoned':
      return `${cap(L)} left the game${though}.`;
    default:
      return `${cap(W)} won.`;
  }
}

/** The one line that sums it up. */
export function headlineOf(s: Story): string {
  const [S, O] = [teller(s), rival(s)];
  const Y = cap(S);
  const position = (w: number) => (w >= WINNING ? 'winning' : w > LEVEL.high ? 'better' : 'level');
  const climbed = s.chapters.find((c) => c.kind === 'rise' && c.start <= 30 && c.end >= LEVEL.low && c.ply === undefined);
  if (s.result === 'draw') {
    if (s.high >= 85 && s.low <= 15) return 'Both sides were winning at some point, and neither took it.';
    if (s.high >= 85) return `${Y} let a win slip to a draw.`;
    if (s.low <= 15) return `${Y} saved a draw from a losing position.`;
    return 'An even game that ended in a draw.';
  }
  const off = { resignation: 'resigned', time: 'ran out of time', abandoned: 'left the game' }[s.end as string];
  if (s.result === 'loss') {
    if (off && s.final >= LEVEL.low) {
      const p = position(s.final);
      return s.end === 'resignation' && p !== 'better' ? `${Y} resigned a ${p} game.` : `${Y} ${off} in a ${p} position.`;
    }
    if (climbed) return `${Y} fought back ${climbed.end >= WINNING ? 'to a winning position' : climbed.end > LEVEL.high ? 'to a better position' : 'to level'}, then it got away.`;
    if (s.high >= 85) return `${Y} had this one won, and it slipped away.`;
    if (s.high >= AHEAD) return `${Y} had a real chance here, and it got away.`;
    const fall = s.chapters.find((c) => c.kind === 'fall');
    if (!fall || fall.phase === 'opening') return `${Y} fell behind early and never got back.`;
    return `${Y} ${s.mine ? 'were' : 'was'} in it until the ${fall.phase}, then the game got away.`;
  }
  if (off && s.final <= LEVEL.high) return `${cap(O)} ${off} in a ${position(100 - s.final)} position.`;
  if (s.low <= 20) return `${Y} came back from a losing position to win.`;
  if (s.leadChanges >= 3) return `A wild game, and ${S} came out on top.`;
  const last = s.chapters.filter((c) => c.kind === 'rise').at(-1);
  if (s.low >= LEVEL.low) return `${Y} ${s.mine ? 'were' : 'was'} never in trouble.`;
  if (last?.ply !== undefined) return `${Y} took the chance when it came.`;
  return `${Y} took over in the ${last?.phase ?? 'middlegame'} and saw it through.`;
}

/** The game in Margin's own words. */
export function tellStory(s: Story): Telling {
  const out: string[] = [];
  let phase: string | undefined;
  let then = 0;
  s.chapters.forEach((c, i) => {
    // An even start is no news once there is this much to tell.
    if (c.kind === 'quiet' && isLevel(c.end) && s.chapters.length > 3) return;
    const said = clause(s, c, i + s.chapters.length);
    const prev = s.chapters[i - 1];
    if (c.straightBack && prev && prev.kind !== 'quiet' && out.length) {
      out[out.length - 1] = `${out.at(-1)!.slice(0, -1)}, but ${said}.`;
      return;
    }
    const where = c.kind === 'quiet' ? '' : c.phase !== phase ? `In the ${c.phase}, ` : then++ % 2 ? 'After that, ' : 'Then ';
    if (c.kind !== 'quiet') phase = c.phase;
    out.push(cap(`${where}${said}.`));
  });
  // Lost with a good position on the board: that is the news.
  if (s.result === 'loss' && s.final > LEVEL.high) out.push(`${cap(were(teller(s)))} still ${s.final >= WINNING ? 'winning' : 'better'} at the end${s.lastGift ? `, and ${rival(s)}'s last move was a big mistake` : ''}.`);
  return { headline: headlineOf(s), text: out.join(' ') };
}

// ---- The rows under it ----

function titleOf(s: Story, i: number): string {
  const c = s.chapters[i]!;
  const next = s.chapters[i + 1];
  const lastTurn = !s.chapters.slice(i + 1).some((x) => x.kind !== 'quiet');
  if (c.kind === 'quiet') {
    if (s.chapters.length === 1) return isLevel(c.end) ? 'Level throughout' : c.end > 50 ? 'In front throughout' : 'Behind throughout';
    return isLevel(c.end) ? 'A level start' : c.end > 50 ? 'A good start' : 'A hard start';
  }
  if (c.kind === 'wild') return 'Blow for blow';
  if (c.kind === 'rise') {
    if (next?.straightBack) return 'The chance';
    if (c.start <= 30 && c.end >= LEVEL.low) return c.ply === undefined ? 'The comeback' : 'A way back';
    if (c.end >= AHEAD) return lastTurn && s.result === 'win' ? 'The breakthrough' : 'Taking over';
    return 'Back to level';
  }
  if (c.straightBack) return 'Handed back';
  if (lastTurn && s.result === 'loss') return 'It gets away';
  if (c.start >= AHEAD) return c.end >= LEVEL.low ? 'The lead slips' : 'The game turns';
  return 'Falling behind';
}

function detailOf(s: Story, c: Chapter): string {
  const phase = cap(c.phase);
  if (c.kind === 'quiet') {
    const up = c.end > LEVEL.high ? c.won : c.end < LEVEL.low ? c.lost : undefined;
    return up ? `${cap(piecesText(up))} ${c.end > 50 ? 'up' : 'down'}` : 'No big mistakes';
  }
  if (c.kind === 'wild') return `${phase} · big mistakes on both sides`;
  if (c.ply !== undefined) {
    const [by, to] = c.kind === 'rise' ? [rival(s), teller(s)] : [teller(s), rival(s)];
    return `${phase} · ${mistake(c, by, to) ?? oneBy(c, by)}`;
  }
  const pieces = c.kind === 'rise' ? c.won && `${piecesText(c.won)} won` : c.lost && `${piecesText(c.lost)} lost`;
  const moves = c.moves > 2 ? 'several moves' : 'a couple of moves';
  return `${phase} · ${pieces ?? (c.mistakes ? `${c.mistakes > 1 ? `${NUMBER[c.mistakes] ?? 'several'} mistakes` : 'a mistake'}${c.kind === 'rise' ? ` by ${rival(s)}` : c.mistakes > 1 ? '' : ' and smaller slips'}` : c.kind === 'fall' && c.gradual ? `${moves}, no single blunder` : moves)}`;
}

/** The game as rows to tap. */
export function chapterRows(s: Story): ChapterRow[] {
  return s.chapters.map((c, i) => ({
    id: c.id,
    title: titleOf(s, i),
    detail: detailOf(s, c),
    chances: c.kind === 'quiet' ? `about ${c.end}%` : `${c.start}% to ${c.end}%`,
    // The move that did it, once it has been played; else where it begins.
    at: c.ply !== undefined ? c.ply + 1 : c.kind === 'quiet' ? c.to : Math.min(c.from + 1, c.to),
    tone: c.kind === 'rise' ? 'up' : c.kind === 'fall' ? 'down' : 'even',
  }));
}

function clockText(ms: number): string {
  const t = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(t / 3600);
  const mm = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

/** What went best, what cost most and what the clock had to do with it. Only for the player's own game. */
export function storyRows(s: Story): StoryRow[] {
  if (!s.mine) return [];
  const out: StoryRow[] = [];
  const g = s.good;
  if (g)
    out.push({
      id: 'good',
      label: g.kind === 'hard-move' ? 'Your best move' : 'Your best stretch',
      at: g.at,
      text:
        g.kind === 'climb' ? `From ${g.start}% to ${g.end}% in the ${g.phase}, without a slip.`
        : g.kind === 'hard-move' ? `A hard one to find, in the ${g.phase}.`
        : g.kind === 'clean-finish' ? `Once you were winning, you played ${g.moves} moves to the end without a slip.`
        : `${g.moves} good moves in a row, ${g.since ? `from the ${g.since} into the ${g.phase}` : `in the ${g.phase}`}.`,
    });
  const c = s.costly === undefined ? undefined : s.chapters[s.costly];
  if (c) {
    const how = c.kind === 'wild' ? 'The mistakes you traded' : c.ply !== undefined ? 'One move' : c.mistakes ? (c.mistakes > 1 ? `${cap(NUMBER[c.mistakes] ?? 'several')} mistakes` : 'One mistake and some smaller slips') : `${c.gradual ? 'No single blunder, but s' : 'S'}everal moves`;
    out.push({ id: 'cost', label: 'What cost you most', at: c.ply !== undefined ? c.ply : c.from, text: `${how} in the ${c.phase}, from ${c.start}% to ${c.end}%.` });
  }
  const k = s.clock;
  if (k?.kind === 'short') {
    const fell = k.startMs! - k.endMs! >= 5000;
    const began = k.late
      ? `As the game got away you ${fell ? `went from ${clockText(k.startMs!)} to ${clockText(k.endMs!)}` : `were down to ${clockText(k.endMs!)}`}.`
      : fell ? `You had ${clockText(k.startMs!)} when that began and ${clockText(k.endMs!)} when it ended.` : `You had ${clockText(k.endMs!)} left by then.`;
    out.push({ id: 'clock', label: 'Clock', text: `${began} Your opponent had ${clockText(k.theirsMs!)}.` });
  } else if (k?.kind === 'fast') {
    const sec = Math.round(k.spentMs! / 1000);
    out.push({ id: 'clock', label: 'Clock', text: `That move took you ${sec < 1 ? 'less than a second' : sec === 1 ? 'one second' : `${sec} seconds`}, with ${clockText(k.leftMs!)} left.` });
  }
  return out;
}

/** What the summary function is sent: the story in facts. No names and no moves. */
export interface StoryRequest {
  you: boolean;
  headline: string;
  story: { id: string; text: string }[];
  /** Why the last answer was refused. */
  retry?: string;
}

export const storyRequest = (s: Story): StoryRequest => ({ you: s.mine, headline: headlineOf(s), story: storyFacts(s) });

const STORY_VERSION = 3;

/** Changes whenever the facts, or what a model is asked to do with them, change. */
export function storyStamp(s: Story): string {
  const text = `${STORY_VERSION}|${JSON.stringify(storyRequest(s))}`;
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
