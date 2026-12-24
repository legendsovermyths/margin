# How the new review was built and tested

The work was done on 22 to 24 December 2026. This document covers what was wrong, what was built, how it was tested, and what still isn't good enough. All the results are in [REVIEW-REPORT.md](REVIEW-REPORT.md).

## Where it started

The old review was measured before anything was changed: on 36 Lichess games, and on 12 of the owner's games, rated 480 to 545.

- Of the moves it called errors, 12% weren't.
- One in ten claims in its explanations, such as "this wins a knight", didn't hold up.
- In the owner's games it marked 6.5 moves per game as errors. For 17 of those 78 it gave no real reason.
- It had plain bugs. Repeating moves into a draw from a won position was called fine in 57 of 80 games.

So there were two jobs: make it right, and make it useful to a 550-rated player.

## How it was built

It was built in steps, and each step was measured before the next one started.

1. **The test bench.** One command, `npm run bench`, scores the whole review. It came first, so that every later change could be judged by numbers.
2. **Bug fixes.** Nine of them. After this, accuracy matched Lichess's own figure in all 594 cases, up from 27%.
3. **Two searches before calling a move an error.** Wrongly flagged moves on the 36 games fell from 13% to 4%.
4. **Your level.** Maia-3 was added, so a move is judged by what players of the same rating find. Errors flagged in the owner's games went from 6 a game to 4.
5. **The reasons.** Explanations were rewritten, and claims about winning material are now checked by separate searches.
6. **The review screens.** Guided moments, trying a move before seeing the answer, and one thing to remember.
7. **Patterns** across games, and smaller things such as sharing a moment.

Some ideas failed and were dropped. The first way of explaining quiet mistakes was no better than chance. "What's the threat?" was wrong one time in seven until it used two searches.

## How it was tested

**Against a much longer search.** Every position in the test games was searched by Stockfish for far longer than the app can afford. The review was then compared with that. This is the main test. It isn't perfect, because the judge is also Stockfish, only slower.

**On games it had never seen.** Rules tuned on some games always look good on those games. So there were three sets:

| Games | Used for |
|---|---|
| 36 | Making the rules |
| 100 | A first honest test. It found faults, which were fixed |
| 100 more | The final test |

**By reading the sentences.** The bench picks each claim out of the finished text and checks it, using code that is separate from the code that wrote it. This found mistakes that ordinary tests had missed.

**Against known answers.** Lichess's accuracy numbers, exact endgame results, and 80 games where a winning side let the game be drawn by repetition.

**In the usual ways.** There are 659 unit tests, tests that click through the Mac app, and tests that review whole games with the real engine. The iPhone app was tapped through in a simulator. A separate reviewer read the code for steps 5 to 7 and found 12 bugs. All are fixed.

## The final result

On the last 100 games:

| | Result | Target |
|---|---|---|
| Moves called an error that aren't | 2.3% | 5% or less |
| Claims that hold | 98.0% | 99% |
| Errors with a real reason, players under 1200 | 96.7% | 98% |
| Full review on the Mac | about 31 s | about 20 s |

The last three missed their targets. After the test, the wording was made more careful where it had been wrong. On the same games, 99.0% of the claims stated as fact now hold. That isn't a fair test, though, because those games had been looked at by then.

## What to know before relying on it

- **It misses some errors on purpose.** It would rather say nothing than call a good move bad. About a quarter of the moves the long search calls errors aren't called errors here. Nearly half of those are marked as a close call instead.
- **"Wins a pawn", a few moves later,** is the weakest kind of claim. It held 48 times out of 51.
- **Strong players get fewer reasons.** Above 2000, a quarter of flagged moves have none.
- **The iPhone's speed hasn't been measured.**
- **Not tested:** VoiceOver, and how reading aloud sounds.

## Running the tests

```sh
npm test                # everything except the Mac app's screens; about 15 minutes
npm run test:e2e        # clicks through the Mac app
npm run bench           # scores the review; slow the first time
npm run bench -- --fresh --failures    # the final 100 games, with every failure listed
```

Both sets of 100 games have been looked at now. The next fair test needs new ones.
