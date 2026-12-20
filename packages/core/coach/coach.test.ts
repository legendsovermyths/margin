import { describe, expect, it } from 'vitest';
import type { ExplainFacts } from '../explain/facts';
import type { CoachFacts } from './facts';
import { acceptCoachOutput, templateStory, validateMomentComment, validateStory } from './index';

const rf8: ExplainFacts = {
  ply: 27,
  moveNumber: 14,
  side: 'Black',
  moveSan: 'Rf8',
  cls: 'blunder',
  evalBefore: '−7.0',
  evalAfter: '+8.8',
  lossPct: 95,
  bestSan: 'Nxe5',
  bestEval: '−7.0',
  bestLineSan: ['Nxe5', 'O-O'],
  replyLineSan: ['Qxe6+', 'Kd8'],
  motifsPlayed: [],
  motifsMissed: [
    { kind: 'hanging', by: { role: 'knight', square: 'c6', color: 'b' }, targets: [{ role: 'queen', square: 'e5', color: 'w' }], lineSan: ['Nxe5'], gain: 9 },
  ],
  threats: [],
  phase: 'middlegame',
};

const facts = (over: Partial<CoachFacts> = {}): CoachFacts => ({
  white: { name: 'sword_of', rating: 550 },
  black: { name: 'anibitte', rating: 379 },
  you: 'Black',
  result: '1-0',
  termination: 'sword_of won by checkmate',
  winner: 'White',
  opening: { name: 'Italian Game', leftBook: '4.c3' },
  accuracy: { white: 53.7, black: 45.7 },
  finalPhase: 'endgame',
  cpFinal: 10_000,
  lastMove: '38.Rxe1#',
  moments: [
    {
      ply: 27,
      label: '14...Rf8',
      side: 'Black',
      player: 'anibitte',
      kind: 'blunder',
      cls: 'blunder',
      classWord: 'Blunder',
      evalBefore: '−7.0',
      evalAfter: '+8.8',
      explanation: 'Blunder. Rf8 changes the evaluation from −7.0 to +8.8. Best was Nxe5 (−7.0), which wins the queen on e5.',
      facts: rf8,
      phase: 'middlegame',
      cpBefore: -700,
      cpAfter: 880,
    },
  ],
  principles: [{ id: 'punish-errors', side: 'Black', text: '…', plies: [27] }],
  arc: { phases: { opening: 'level', middlegame: 'Black', endgame: 'White' }, leadChanges: 2, comeback: 'White', timeTrouble: ['Black'] },
  ...over,
});

const story = (ref: string, text: string) => validateStory([{ ref, text }], facts());

describe('coach story validation', () => {
  it('the template synopsis always passes', () => {
    const s = templateStory(facts());
    expect(s.map((x) => x.ref)).toEqual(['opening', 'arc', 'moment:27', 'result']);
    expect(validateStory(s, facts()).rejected).toEqual([]);
  });

  it('accepts a grounded sentence with names, numbered moves and evaluations', () => {
    expect(story('moment:27', 'With the queen on e5 there for the taking, anibitte played 14...Rf8 instead of Nxe5, and −7.0 became +8.8.').rejected).toEqual([]);
    expect(story('moment:27', 'You were winning at −7.0, but 14...Rf8 let White back in.').rejected).toEqual([]);
  });

  it('rejects a move pinned on the wrong side or number', () => {
    expect(story('moment:27', 'White played 14.Rf8 and the game turned.').rejected[0]?.reason).toMatch(/numbered move/);
    expect(story('moment:27', 'Black played 15...Rf8 and the game turned.').rejected[0]?.reason).toMatch(/numbered move/);
  });

  it('rejects standing claims the evaluation does not support', () => {
    // Claims are checked against the evaluations of the cited fact.
    expect(story('opening', 'White was better out of the Italian Game.').rejected[0]?.reason).toMatch(/White is better/);
    expect(story('result', 'anibitte was winning at the end.').rejected[0]?.reason).toMatch(/Black is winning/);
    expect(story('moment:27', 'After 14...Rf8 White was winning again.').rejected).toEqual([]);
  });

  it('rejects wrong results and endings, but not "won the queen"', () => {
    expect(story('result', 'anibitte won by checkmate.').rejected[0]?.reason).toMatch(/Black won/);
    expect(story('result', 'sword_of won on time.').rejected[0]?.reason).toMatch(/ending time/);
    expect(story('result', 'sword_of won with 38.Rxe1#, checkmate.').rejected).toEqual([]);
    expect(story('moment:27', 'Nxe5 won the queen, but 14...Rf8 was played instead.').rejected).toEqual([]);
  });

  it('rejects class words in the wrong place or on the wrong side', () => {
    expect(story('opening', 'The Italian Game started with a blunder.').rejected[0]?.reason).toMatch(/class word/);
    expect(story('moment:27', 'White made a blunder with Rf8.').rejected[0]?.reason).toMatch(/wrong side/);
  });

  it('rejects unlicensed terms, phases, moves and exclamation marks', () => {
    expect(story('moment:27', 'Black built an outpost with 14...Rf8.').rejected[0]?.reason).toMatch(/term outpost/);
    expect(story('moment:27', 'In the endgame, Black played 14...Rf8.').rejected[0]?.reason).toMatch(/phase/);
    expect(story('moment:27', 'Black should have played Qd7.').rejected[0]?.reason).toMatch(/unsupported move/);
    expect(story('moment:27', 'What a moment for 14...Rf8!').rejected[0]?.reason).toMatch(/exclamation/);
  });

  it('checks counts written as words', () => {
    const f = facts();
    const m = f.moments[0]!;
    const withMate = facts({ moments: [{ ...m, facts: { ...m.facts, missedMateIn: undefined, allowsMateIn: 2 } }] });
    expect(validateStory([{ ref: 'moment:27', text: 'After 14...Rf8 White had mate in two.' }], withMate).rejected).toEqual([]);
    expect(validateStory([{ ref: 'moment:27', text: 'After 14...Rf8 White had mate in three.' }], withMate).rejected[0]?.reason).toMatch(/number three/);
  });

  it('only addresses "you" when the user’s side is known', () => {
    const f = facts({ you: undefined });
    expect(validateStory([{ ref: 'moment:27', text: 'You played 14...Rf8.' }], f).rejected[0]?.reason).toMatch(/you/);
  });
});

describe('coach moment comments', () => {
  it('uses a principle only when it was triggered for that side and move', () => {
    const ok = { ply: 27, text: 'Rf8 let the hanging queen on e5 go; Nxe5 punishes it.', principle: 'punish-errors' };
    expect(validateMomentComment(ok, facts())).toEqual({ ok: true });
    expect(validateMomentComment({ ...ok, principle: 'castle-early' }, facts()).ok).toBe(false);
    expect(validateMomentComment({ ply: 27, text: 'Rf8 ignores development.' }, facts()).ok).toBe(false);
  });

  it('must mention the move and agree in tone', () => {
    expect(validateMomentComment({ ply: 27, text: 'The queen was free.' }, facts()).ok).toBe(false);
    expect(validateMomentComment({ ply: 27, text: 'Rf8 was a strong move.' }, facts())).toMatchObject({ ok: false, reason: 'praises an error' });
  });
});

describe('acceptCoachOutput', () => {
  it('keeps the model story when it validates, and falls back to the template otherwise', () => {
    const good = {
      story: [
        { ref: 'opening', text: 'The Italian Game left theory with 4.c3.' },
        { ref: 'moment:27', text: 'anibitte stood at −7.0 until 14...Rf8 passed on Nxe5, and it became +8.8.' },
        { ref: 'result', text: 'sword_of won by checkmate with 38.Rxe1#.' },
      ],
      moments: [{ ply: 27, text: 'Rf8 left the queen on e5 alone when Nxe5 took it.', principle: '' }],
    };
    const r = acceptCoachOutput(good, facts());
    expect(r.storySource).toBe('coach');
    expect(r.story).toHaveLength(3);
    expect(r.moments[27]?.text).toContain('Rf8');

    const bad = { story: [{ ref: 'result', text: 'anibitte won.' }, { ref: 'moment:27', text: 'Black blundered with 9.Qd7.' }], moments: [] };
    const fb = acceptCoachOutput(bad, facts());
    expect(fb.storySource).toBe('template');
    expect(fb.rejected.length).toBe(2);
  });
});

describe('coach freedom, within the facts', () => {
  const f = facts();
  const one = (ref: string, text: string, ff = f) => validateStory([{ ref, text }], ff).rejected[0]?.reason;

  it('tells the arc of the game, but only as it went', () => {
    expect(one('arc', 'The middlegame belonged to Black, and the lead changed hands 2 times.')).toBeUndefined();
    expect(one('arc', 'It was a real seesaw, and sword_of fought back to win.')).toBeUndefined();
    expect(one('arc', 'White was better in the middlegame.')).toMatch(/White is better/);
    expect(one('arc', 'The lead changed hands 4 times.')).toMatch(/number 4/);
    const calm = facts({ arc: { phases: { opening: 'level' }, leadChanges: 0, timeTrouble: [] } });
    expect(one('arc', 'It was a real rollercoaster.', calm)).toMatch(/lead did not change/);
    expect(one('aside', 'You came back in style.', calm)).toMatch(/comeback/);
    expect(one('aside', 'The clock started to bite.', calm)).toMatch(/short of time/);
  });

  it('allows pure colour, and nothing more, in asides', () => {
    expect(one('aside', 'What a game to learn from.')).toBeUndefined();
    expect(one('aside', 'Black was winning all along.')).toMatch(/claim/);
    expect(one('aside', 'That queen on e5 was the whole story.')).toBeDefined();
    expect(validateStory([1, 2, 3].map(() => ({ ref: 'aside', text: 'What a game.' })), f).rejected[0]?.reason).toBe('too many asides');
  });

  it('keeps "you" on your own moves', () => {
    const theirs = facts({ moments: [{ ...f.moments[0]!, side: 'White', player: 'sword_of', label: '14.Rf8', facts: { ...f.moments[0]!.facts, side: 'White' } }] });
    expect(validateMomentComment({ ply: 27, text: 'You played Rf8, a Blunder.' }, theirs).ok).toBe(false);
    expect(validateMomentComment({ ply: 27, text: 'Your opponent played Rf8, a Blunder.' }, facts()).ok).toBe(false);
    expect(validateMomentComment({ ply: 27, text: "Your opponent's queen on e5 was free, and Rf8 let it go." }, facts())).toEqual({ ok: true });
  });

  it('drops bad sentences instead of the whole story, and fills in the ending', () => {
    const r = acceptCoachOutput(
      {
        story: [
          { ref: 'opening', text: 'The Italian Game left theory with 4.c3.' },
          { ref: 'arc', text: 'It was a real seesaw.' },
          { ref: 'moment:27', text: 'Then 14...Rf8 let the queen on e5 go free.' },
          { ref: 'result', text: 'anibitte won.' },
        ],
        moments: [],
      },
      f,
    );
    expect(r.storySource).toBe('coach');
    expect(r.story.map((s) => s.ref)).toEqual(['opening', 'arc', 'moment:27', 'result']);
    expect(r.story[3]!.text).toBe('sword_of won by checkmate.');
  });

  it('does not trip on ordinary wording', () => {
    expect(one('moment:27', 'An early Blunder with 14...Rf8 handed your opponent the game back.')).toBeUndefined();
    expect(one('moment:27', 'Then 14...Rf8 let sword_of back into the game.')).toBeUndefined();
    expect(one('moment:27', "sword_of's Blunder came at 14...Rf8.")).toMatch(/wrong side/);
  });

  it('checks spelled-out counts of lead changes', () => {
    expect(one('arc', 'A tense game with two lead changes.')).toBeUndefined();
    expect(one('arc', 'A tense game with five lead changes.')).toMatch(/number five/);
  });
});

