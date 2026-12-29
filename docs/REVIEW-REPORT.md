# How accurate is Margin's review?

*24 December 2026. Every number here comes from `npm run bench`, and every failure is listed in [`bench/results/failures`](../packages/core/bench/results/failures). Rerun it after any change to the review.*

## The short answer

The final test used 100 games the review had never seen, by players from 700 to 2900, at the Mac's default setting (Balanced).

| | Result | Target | |
|---|---|---|---|
| Moves called an error that aren't one | **2.3%** (16 of 699) | 5% or less | Met |
| Mistake, Miss or Blunder that is actually fine | **2 of 594** | 0 | Just missed |
| Claims in explanations that hold | **98.0%** (863 of 881) | 99% | Missed |
| Flagged moves with a concrete reason, players under 1200 | **96.7%** (261 of 270) | 98% | Just missed |
| The same on your own 12 games | **98%** (48 of 49) | 98% | Met |
| Good moves explained only by what the engine thinks | **2.1%** (1.1% on your games) | 0 | Missed |
| Statements in "Why is White better?" that are true of the board | **7,909 of 7,909** | – | |
| A threat named by "What's the threat?" is real | **98%** (183 of 187) | – | |
| "No threat stands out" is right | **93%** (286 of 307) | – | |
| Accuracy equals Lichess's own number | **594 of 594** | all | Met |
| A won game repeated into a draw is noticed | **80 of 80** | all | Met |
| Endgame moves that keep the exact result, called errors | **2 of 216** | 0 | See below |

The two endgame moves missed a mate in one but still win. Margin calls that a Miss on purpose, because it is there to be seen.

"Wrong" here means that the same engine, searching 4 to 27 times longer, disagrees. That is a stronger opinion, not the truth. Near a threshold the two can differ without either being wrong.

## What the 98.0% led to

I promised that if 99% couldn't be reached, the review would say less. So after that test:

- **Where a quiet mistake leads** ("your king ends up in more danger") held 44 times out of 51. It now says "most likely".
- **A piece lost for a pawn** used to say "Kxf7 wins the knight for it", which was marked wrong when a second pawn came back later. It now says "Kxf7 takes back, and a knight is worth more than a pawn".

On the same games, with those changes:

| | Fresh games | First unseen set |
|---|---|---|
| Claims stated as fact that hold | **99.0%** (820 of 828) | **99.4%** (620 of 624) |
| "Most likely" claims that hold | 44 of 51 (86%) | 35 of 37 (95%) |

These games had been looked at by then, so treat the second table as an estimate, not a clean test. The clean result is 98.0%.

What didn't help, tested on all 236 games: searching each claim twice as deeply, asking for a third search to agree, and requiring the material to stay won for longer. Each threw away true claims about as fast as false ones.

## Which claims fail

On the fresh games, with the final wording:

| Claim | Holds |
|---|---|
| Better was X | 343 of 343 |
| This allows mate; there was mate; the better move avoids it | 110 of 110 |
| X attacks and wins your piece; X takes back something worth more | 119 of 120 |
| You missed X, which wins | 98 of 99 |
| X pins, forks or skewers; X traps a piece | 43 of 43 |
| No piece is lost right away | 35 of 35 |
| The reply wins a pawn, a few moves on | 48 of 51 |
| The reply wins material | 24 of 27 |

The last two are the weak ones. They rest on several moves of play, and a longer search sometimes finds a way to win the pawn back. In the three "wins material" failures a pawn is still lost, but not more.

The seven "the threat is mate" explanations aren't in the total, because they are a judgement: the threat is real, but in five of the seven the player could still have dealt with it.

## Mac and iPhone

The iPhone uses the *Fast* setting by default, which searches less.

| Fresh games | Mac (Balanced) | iPhone (Fast) |
|---|---|---|
| Called an error, but isn't | 2.3% | 2.7% |
| Mistake or worse that is actually fine | 2 of 594 | 4 of 577 |
| Claims stated as fact that hold | 99.0% | 98.5% |
| Concrete reason, players under 1200 | 96.7% | 97.4% |

At the same setting both give the same review: 246 moves in 5 games had identical grades and text in the iPhone simulator and on the Mac. That hasn't been checked on a real iPhone.

## What it misses

To avoid false alarms, a move is only called an error when two different searches agree. The price: of 927 moves the deep search calls errors, 244 (26%) weren't called one. Of those, 127 were marked as close calls and 117 passed without a word. Of those 117, 103 are inaccuracies and 14 are more serious. Another 352 are shown as finer points, because few players at that level would find better.

For stronger players more errors have no concrete reason: 16% between 1600 and 2000, and 25% above 2000. Those moves are often about small positional differences, and the review says so instead of inventing a reason.

## Since then: your first reports (26 December 2026)

Your first three "This looks wrong" reports were all right, and each had its own cause:

- **A false sacrifice.** The check for "can this be taken?" ignored pins. A pinned piece can't take any more, anywhere in the review.
- **"Best" for walking into mate in one.** When every move gets mated, they all looked equal. Now a move that brings a short mate closer is a mistake, or at least not "best", and the explanation says so.
- **"Good" for a costly mistake.** Errors were let off when few players at the level would find the *best* move, even if most would play something far better. Now that counts too, and what is still let off is never called "good" when it cost a lot.

On the two unseen sets this names 64 more errors, and the number of false ones didn't change (12 of 577 and 16 of 724; before, 12 of 538 and 16 of 699). On 39 of your reviewed games, 48 of 2,562 grades changed. For the 47 that got stricter, a search of 25 million positions per move confirmed 46; the last one does allow mate in one, but the other moves were mated too, only later.

Both endgame moves above are now four: two allow a mate in one in a lost position.

## Explanations, second round (29 December 2026)

A reported move showed two things: costly moves were still called good, and the text often said something true but useless ("You give check"). So costly moves are now graded for what they cost at every rating, the review names many more ideas and tactics, and it says only what separates your move from the better one.

| 200 unseen games, players 700 to 2900 | Before | Now |
|---|---|---|
| Claims checked | 1,562 | 3,979 |
| Claims that hold | 98.7% | **98.8%** |
| Real errors not called one | 26.7% | **17.3%** |
| Called an error, but not in the deeper search | 2.2% | 4.4% |
| of those, clearly fine | 0.9% | 0.8% |

The new rules hadn't seen these games at first, and 97.4% of claims held. I then toned down the wordings that promised too much ("has to move", "gets ready to castle"), so the last figure is no longer a blind test.

The third row is the gain and the fourth the price: near the line between "good" and "inaccuracy" the two searches differ more often. Clearly wrong alarms didn't go up.

For what separates two moves, the check asks whether the same difference is still there in much deeper lines, using the same detector. It can't show that the detector's definition is a good one; that rests on the tests and on reading the results.

New tactics agree with Lichess's labels on 120,000 puzzles 90% of the time or better for trapped pieces, luring a piece, x-rays, en passant, queening and five named mates. For deflections, taking the defender, in-between moves and clearing the way it is lower, because Lichess labels them more narrowly; the examples I read were right.

## Speed

Your 12 games on your Mac (M3 Max), nothing saved from before:

| | First look | Whole review |
|---|---|---|
| Balanced | 3 s | **31 s** (13 to 49) |
| Fast | 1 s | **22 s** (11 to 38) |

The target was about 20 s. Checking the explanations added about 8 s. Moves can be read as soon as they are graded; the explanations fill in after that. The iPhone hasn't been timed. It will be slower than the Mac, perhaps a minute or two for a full game. That is a rough guess, so it is the first thing to measure.

## How the games were used

| Set | Games | Used for |
|---|---|---|
| Tuning | 36 | Making the rules |
| First unseen set | 100 | First honest test, on 23 December. It found faults, which were fixed |
| Fresh | 100 | The final test above |
| Yours | 12 | Checking that it reads right at 480 to 545 |

All but yours are Lichess games picked at random by rating. The two unseen sets are used up now: a future final test needs new games.
