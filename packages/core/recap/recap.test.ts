import { describe, expect, it } from 'vitest';
import type { GuideInput } from '../guide/guide';
import type { ExplainFacts } from '../explain/facts';
import { checkRecap } from './check';
import { recapFacts, recapText, type RecapFacts } from './recap';

const PHASE = (i: number) => (i < 4 ? 'opening' : i < 16 ? 'middlegame' : 'endgame');

/** A game from White's winning chances after each move. `slip` is the ply of a mistake, with its facts. */
function game(wins: number[], o: { result?: GuideInput['game']['result']; me?: 'w' | 'b'; end?: string; slip?: number; facts?: Partial<ExplainFacts>; sans?: Record<number, string> } = {}): GuideInput {
  const plies = wins.map((_, i) => ({ san: o.sans?.[i] ?? 'Nf3', color: i % 2 ? ('b' as const) : ('w' as const), moveNumber: (i >> 1) + 1 }));
  return {
    game: { result: o.result ?? '1-0', white: { name: 'Ada' }, black: { name: 'Bo' }, myColor: o.me, termination: o.end },
    plies,
    winsWhite: [50, ...wins],
    moves: plies.map((_, i) => ({ cls: i === o.slip ? 'blunder' : 'good' })),
    facts: plies.map((_, i) => ({ phase: PHASE(i), ...(i === o.slip ? o.facts : {}) })),
  } as unknown as GuideInput;
}
const level = [50, 50, 50, 50, 50];
const long = Array<number>(12).fill(90);
const knight: Partial<ExplainFacts> = { loses: { role: 'knight', square: 'e5', color: 'b' }, materialLost: 3 };

describe('how a game went', () => {
  it('tells what turned it, and that the lead held', () => {
    const g = game([...level, 90, ...long], { me: 'w', slip: 5, facts: knight, sans: { 6: 'Bxe5' }, end: 'Ada won by resignation' });
    expect(recapText(recapFacts(g)!)).toBe(
      'It was level when the opening was over. Then a mistake in the middlegame cost your opponent a knight, and you were ahead from there to the end. Your opponent resigned.',
    );
  });
  it('says a piece was lost only when it was taken in the game, for nothing', () => {
    const lost = (over: Partial<Parameters<typeof game>[1]>) => recapFacts(game([...level, 90, ...long], { slip: 5, facts: knight, sans: { 6: 'Bxe5' }, ...over }))!.turn!.lost;
    expect(lost({})).toBe('knight');
    expect(lost({ sans: { 6: 'Bb3' } })).toBeUndefined();
    expect(lost({ facts: { ...knight, took: 'pawn' } })).toBeUndefined();
    expect(lost({ facts: { ...knight, materialLost: 1 } })).toBeUndefined();
    expect(lost({ facts: { ...knight, lostEitherWay: true } })).toBeUndefined();
  });
  it('knows a comeback, a swinging game, and a win the position did not promise', () => {
    expect(recapText(recapFacts(game([50, 50, 50, 50, 15, 90, 92], { me: 'w', slip: 5, sans: { 6: 'Qh7#' } }))!)).toBe(
      'You were losing at one point, but a mistake by your opponent in the middlegame put you ahead. You won by checkmate.',
    );
    const f = recapFacts(game([50, 50, 50, 50, 80, 20, 80, 20, 85, 90], { me: 'b', end: 'Ada won on time' }))!;
    expect(f.swings).toBe('many');
    expect(recapText(f)).toMatch(/^It went back and forth: the lead changed hands several times\..*You ran out of time\.$/);
    expect(recapText(recapFacts(game([50, 40, 20, 10], { me: 'b', end: 'Ada won on time' }))!)).toBe('You ran out of time, though you were better at the time.');
  });
  it('tells a draw, and nothing about an unfinished game', () => {
    expect(recapText(recapFacts(game([50, 50, 50, 50, 90, 50, 50], { result: '1/2-1/2', me: 'w', end: 'Game drawn by repetition' }))!)).toBe(
      'It was level when the opening was over. You were winning at one point, but the lead slipped away. It ended in a draw by repetition.',
    );
    expect(recapFacts(game([50], { result: '*' }))).toBeUndefined();
  });
});

describe('the checker for a model’s wording', () => {
  const f: RecapFacts = { white: 'you', black: 'your opponent', winner: 'w', end: 'resignation', opening: 'level', led: ['w'], events: [], turn: { phase: 'middlegame', slip: true, lost: 'knight', held: true } };
  const ok = (t: string, x = f) => expect(checkRecap(t, x), t).toEqual({ ok: true });
  const no = (t: string, x = f) => expect(checkRecap(t, x).ok, t).toBe(false);

  it('accepts natural wording of the facts', () => {
    ok('It was level out of the opening until one capture turned the game, and you never looked back. Your opponent resigned.');
    ok('The opening gave nothing away. In the middlegame a slip cost your opponent a knight, and you stayed ahead until they resigned.');
    ok('A mistake by your opponent in the middlegame put you ahead, and you stayed there to the end. Your opponent resigned.');
    ok(recapText(f));
  });
  it('rejects moves, squares, numbers and the wrong player', () => {
    no('It was level until Nxe5 turned the game. Your opponent resigned.');
    no('It was level until a capture on e5 turned the game. Your opponent resigned.');
    no('A knight fell after 20 moves. Your opponent resigned.');
    no('A slip cost you a knight. Your opponent resigned.');
    no('Your opponent took over in the middlegame. You resigned.');
    no('Your opponent won.');
    no('A mistake by you turned the game. Your opponent resigned.');
    no('Your slip in the middlegame turned the game. Your opponent resigned.');
    no('A capture put your opponent ahead. Your opponent resigned.');
    no('It was level until you lost your knight. Your opponent resigned.');
  });
  it('rejects whatever the facts do not say', () => {
    no('Your opponent lost a rook in the middlegame. They resigned.');
    no('It was level until the endgame. Your opponent resigned.');
    no('You came back to win after your opponent resigned.');
    no('The lead changed hands more than once. Your opponent resigned.');
    no('You won by checkmate.');
    no('Your opponent ran out of time.');
    no('Your attack broke through. Your opponent resigned.');
    no('You won easily. Your opponent resigned.');
    no('A capture turned the game. Your opponent resigned.', { ...f, turn: { phase: 'middlegame', slip: true } });
    no('You never looked back. Your opponent resigned.', { ...f, turn: { phase: 'middlegame', slip: true } });
  });
  it('lets the big mistakes be told, each of the player who made it', () => {
    const g: RecapFacts = { ...f, led: ['w', 'b'], comeback: true, events: [{ by: 'w', phase: 'opening', lost: 'rook' }, { by: 'b', phase: 'middlegame', lost: 'knight' }] };
    ok('You lost a rook early, but your opponent dropped a knight in the middlegame and you never looked back. Your opponent resigned.', g);
    ok('A big mistake cost you a rook in the opening. Your opponent gave up a knight in the middlegame, and resigned.', g);
    no('Your opponent lost a rook early. Your opponent resigned.', g);
    no('You lost a knight in the middlegame. Your opponent resigned.', g);
    no('You won a rook early. Your opponent resigned.', g);
    no('Your opponent missed a checkmate. Your opponent resigned.', g);
    no('You lost the game. Your opponent resigned.', g);
    no('You won by checkmate.', { ...g, events: [{ by: 'b', phase: 'endgame', allowedMate: true }] });
  });
  it('understands ways of putting it that are about nobody, or about the side named after', () => {
    const g: RecapFacts = { ...f, led: ['w', 'b'], swings: 'some', events: [{ by: 'b', phase: 'opening' }, { by: 'w', phase: 'middlegame', missedMate: true }, { by: 'b', phase: 'middlegame' }] };
    ok('Neither of you was ahead coming out of the opening. A slip by your opponent in the middlegame put you ahead for good, and they resigned.');
    ok('You traded the lead early on, and you missed a sure win in the middlegame. Your opponent handed the lead back to you and resigned.', g);
    ok('You were ahead and never gave up that lead. Your opponent resigned.', g);
    no('Neither of you was ahead after the opening. Your opponent resigned.', { ...f, opening: 'w' });
    no('A mistake handed the lead to your opponent. Your opponent resigned.');
    no('Your opponent missed a sure win. Your opponent resigned.', g);
  });
  it('never credits anyone with a drawn game', () => {
    const d: RecapFacts = { white: 'you', black: 'your opponent', end: 'agreement', opening: 'level', led: ['w'], letGo: 'w', events: [] };
    ok(recapText(d), d);
    no('You won in the end.', d);
    no('Your opponent was winning, but it ended in a draw.', d);
  });
});
