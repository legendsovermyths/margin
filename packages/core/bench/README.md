# The review bench

One command that scores the whole review: grades, accuracy, draws, endgames and every concrete claim in the explanations.

```sh
npm run bench                              # every section, on the tuning games
npm run bench -- --heldout                 # grades and claims on games never used for tuning
npm run bench -- --only=claims,repetition  # accuracy, repetition, tablebase, grades, claims, wording, panel, threats, mine
npm run bench -- --preset=fast             # another depth setting (default: balanced)
npm run bench -- --single                  # one look at 1M nodes, as reviews were before step 2
npm run bench -- --failures                # list everything that went wrong
npm run bench -- --save=2027-01-05-name    # write the numbers to results/
```

It runs the same review code as the apps, with Stockfish at the desktop's default depth. Searches are kept in `.cache/` (git-ignored), so the first run takes tens of minutes and the next ones a few. `BENCH_WORKERS` sets how many engines run at once; `STOCKFISH_PATH` picks the binary.

## What it measures

| Section | The question | Judged by |
|---|---|---|
| `accuracy` | Do accuracy and phases equal Lichess's own? | Lichess's published numbers for 297 games, from Lichess's own evaluations |
| `repetition` | Is a winning side that repeats into a draw told so? | 80 games drawn by repetition from a won position |
| `tablebase` | Do endgame grades agree with the exact result? | Syzygy tablebases, 221 moves |
| `grades` | How often is a move called an error that isn't one, or an error missed? | The same rules and rating applied to every position searched alone at 8M nodes |
| `claims` | Does "wins the knight", "better was X", "allows mate in 3" hold? | Each claim checked on its own by a 4M–8M node search |
| `wording` | How often is there no concrete reason, or a false "top move"? | Counted |
| `panel` | Is what "Why is White better?" says true of the board? | Each statement read back and checked by separate code |
| `threats` | Is a named threat real, and "no threat" right? | The threatening move searched on its own at 4M nodes |
| `mine` | The same, on the owner's 12 games (480–545) | Counted |

## Reading it honestly

- **The deeper search is a stronger opinion, not the truth.** Near a threshold the two can differ without either being wrong. That is why "clearly fine" and "Mistake, Miss or Blunder" are counted separately, and why Margin marks close calls.
- **"The threat, as the reason" is a judgement**, so it isn't in the total. It fails when the piece named can simply be moved.
- **Two endgame moves stay on the list on purpose.** They missed a mate in one but still win. Margin calls that a Miss, because it is there to be seen.
- **Tune on `tuning`, report on `heldout`.** Don't look at the held-out failures while changing a rule.

## Data

The deep reference for `heldout` isn't built yet (about 5,300 positions to go), so `--heldout` can't score grades until `reference.ts heldout` has finished. It continues where it stopped.

`data/*.json.gz` holds the games (Lichess, CC0, and the owner's chess.com games), Lichess's numbers, the tablebase results and the deep reference. `reference.ts` rebuilds a reference; it takes hours:

```sh
npx vite-node packages/core/bench/reference.ts heldout
```
