# Making Margin's game review the best there is

*Written 22 December 2026, updated 23 December with your decisions and tests on your own games. All steps are built; the results are in §7 and in [REVIEW-REPORT.md](REVIEW-REPORT.md).*

## 1. The short version

**The goal.** A review that helps you understand your own games: *why* a move was wrong, *why* a position is better, at a level that fits your rating. You can already see the evaluation. The app should tell you what it can't.

**Where we are.** The foundations are good: searches are reproducible, the accuracy maths matches Lichess, and explanations are checked before they are shown. But two rounds of testing found real problems:

| What I tested | Today |
|---|---|
| Your good moves that get only a line like "the engine agrees with this one" | **109 of 237** |
| Your moves flagged as errors | **6.5 per game**, almost 1 in 4 |
| Of those, ones with no real reason given | **17 of 78** |
| Of those, ones where fewer than 1 in 4 players at your level would find a good move | **28 of 78** |
| Moves flagged as errors that aren't, by a deeper search | **11.7%** on desktop, **16.1%** on the phone's default |
| Concrete claims in our explanations that hold up | **89.6%**. The best published figure I found is 97.7% |

The first four rows are your 12 most recent games in the test set, at ratings from 480 to 545. The last two are 36 games by players from 700 to 2900.

**What changes:**

1. **It fits your level.** A move that is fine at 550 is called fine. If there was something better, it appears quietly as a *finer point*, never as an error. As your rating rises, the bar rises with it.
2. **It explains.** Every flagged move says what happened, why it matters, and what to look for next time. You can also ask why either side is better.
3. **It is right.** Doubtful verdicts get a second, deeper look, and every claim is checked before you see it.

**The order.** Test bench, bug fixes, your level, the "why", then the new review flow (§7). You get something to try after every step.

## 2. What is wrong today

I ran 36 real rated games (2,039 moves, six rating bands from 700 to 2900) through the current code, then compared the results with a separate search at eight times the desktop's default budget (8 million positions per move). Other checks used Lichess's open database, chess.com's public API and the Lichess endgame tablebase.

### Bugs to fix first

| # | Problem | Evidence | Fix |
|---|---|---|---|
| 1 | **Repetition is invisible.** The engine gets each position without the moves that led to it, so it can't see a draw by repetition. | 1.56% of 299,937 games ended in threefold repetition. In 597 of them the player completing it was at +2 or better. We graded that move Good, Excellent, Best or Great in 58 of 80 I re-ran. With the history supplied, all 80 were flagged. | Send the game's moves to the engine. Treat threefold repetition and the 50-move rule as draws. |
| 2 | **Saved evaluations ignore the 50-move counter.** Stockfish scales every evaluation by that counter, but our cache key leaves it out. | One rook ending is mate in 15 with the counter at 0 and a dead draw at 90. Both share one cache entry. | Add the counter to the key, plus any positions that have already occurred twice. |
| 3 | **Endgame grades ignore the tablebase.** We look up the exact result and then don't use it for grading. | 15 of 220 endgame moves (6.8%) were graded as errors although the true result didn't change. No thrown win or draw was missed. | When the tablebase knows the answer, it decides. |
| 4 | **Fair trades described as losses.** | `7.Bxf6` takes a knight and is taken back. We say "Qxf6 wins material". | Count what the move itself captured. |
| 5 | **"The engine's top move" when it wasn't.** The label covers any move that is equally good. | In your 12 games, 30 moves graded Best were not the engine's first choice, and 17 of those were described as if they were. | Say it only when it is true. Otherwise say what the move does. |
| 6 | **False Brilliants.** | Of 5 in 36 games, I judge 3 wrong. In one, the top three moves were within about 0.4 pawns of each other, around +5.9. In another, the rook was lost whatever was played. | A piece that was lost anyway, or that every good move gives up, is not a sacrifice. The full definition follows in §5.5. |
| 7 | **Retry judges by different rules from the review.** It leaves out the rating adjustment, on both apps. | 6.7% of alternatives the review would call Excellent get "Not quite" in Retry. | Share one judging function. Also offer promotion choices on desktop, which always promotes to a queen. |
| 8 | **"Miss" is too broad.** | Of 72, 29 had no winning chance to miss (best move under 70%), and 18 were still completely winning, often a slightly slower mate. | Require a concrete missed chance. A slower mate is not an error. |
| 9 | **Accuracy doesn't match its label.** The app says it uses "the published Lichess method", but it leaves out book and forced moves. | The maths itself matches Lichess on all 594 player-sides I tested. As shipped, it averages 1.3 points lower, and up to 23 lower. | Match Lichess exactly, as you chose: count every move, and treat mates and the start of the middlegame its way. |

### Weaknesses that need design work

**Explanations often miss the cause.** Our checker makes sure the words match the facts we computed. It doesn't check that those facts are true at greater depth, or that they are the reason the move was bad.

| Claim we make | Holds up |
|---|---|
| Mate claims | 47 of 47 |
| "Better was X" | 191 of 193 |
| "X wins your piece" | 45 of 55 |
| "This is positional: nothing is won or lost" | 63 of 76 |
| "This misses X, which wins…" | 36 of 50 |
| "After this, … wins a pawn" | 25 of 33 |
| **"The threat is X", given as the reason** | **1 of 26** |

In the last row the threat is real, but the player simply answers it. For example, "the threat is exf3, which wins the bishop" when the bishop just moves away. It is true, and it doesn't explain the mistake.

- **34% of errors get no real reason**, only "this one is positional" or the engine's line. It is 7% for blunders, 31% for mistakes, and 46% for players rated 1700 to 2300.
- **21% of the moves we recommend are ones fewer than 5% of similar players would find.** In a third of those cases, a move nearly as good was one that at least 15% would find.
- **Tactic names are attached too loosely.** Compared with Lichess's puzzle labels, 37% of our "skewers" match. Requiring that the line actually wins the skewered piece raises that to 67% and loses almost no real ones (recall 94.7% to 94.4%).

### What is already good, and must not regress

- Results are reproducible, and the phone's engine matched the desktop's in the project's own 11-position test.
- The accuracy maths and the endgame boundary match Lichess exactly.
- The rating adjustment is about right for chess.com ratings. I refitted it on 1.25 million positions, and it was within 9% at every level from 300 to 2000, using the chess.com-to-Lichess conversion the app already uses. It is too steep for games carrying Lichess ratings, which run higher.
- On average our accuracy is within 1.6 points of chess.com's in every rating band (131 games). For a single player in a single game, the typical gap is 6.8 points.

---

## 3. The market

| Product | What it does best | What we should take from it |
|---|---|---|
| **chess.com** | Polished flow: summary, key moments, Show / Best / Retry, a coach with voice. In 2026 it added Takeaways, Skills, Advanced Stats against peers, opening-course checks and a "Tricky" label ([changelog](https://www.chess.com/blog/Product/whats-new-on-chess-com)). | The flow. This is the standard to match. |
| **Lichess** | Free, open, documented. "Learn from your mistakes"; accuracy by phase since July 2026. | Published methods. |
| **Duolingo Chess** | Calls a move Brilliant when *people* were unlikely to find the good moves ([September 2026](https://blog.duolingo.com/engineering-game-review/)). Focuses on key takeaways and avoids annotating everything. | The definition. |
| **Maia Chess**, jquads† | Shows how likely each move is for a human at each rating. | Human likelihood next to engine quality. |
| **Chessalyz** | Asks what you were thinking *before* showing the answer, then builds practice from it ([site](https://chessalyz.ai/)). | The question. |
| **ChessMess** | Publishes how often its explanations are right, including every failure ([test](https://www.chessmess.online/articles/how-accurate-is-the-chess-coach)). | The honesty, and the bar to beat. |
| **DecodeChess**† | Explains threats, plans and what each piece is doing. | Breadth of reasons. |
| **Aimchess**, Lichess Tutor† | Compare you with players of your rating. | Peer comparison. |

† Taken from the research pass. I read the other rows' sources directly.

**Where chess.com is open to attack:**

- **Consistency.** Its help page says the quick analysis on your device and the full review on its servers can give [different labels](https://support.chess.com/en/articles/11845102-why-did-my-move-classification-change-in-game-review).
- **Limits.** Basic accounts get one full review a day, and coach explanations on every move need the top tier. We run on your own machine, so ours can be unlimited.
- **Game rating.** It says the number compares your moves with [what is expected at your rating](https://support.chess.com/en/articles/10773754-how-is-game-rating-calculated-in-game-review). My test in §4 shows how little one game can tell you.

**What players complain about**, from forums, app reviews and Hacker News. Reddit blocked direct access, so treat this as themes rather than frequencies:

1. It says the move is bad but not why.
2. It suggests moves no human would play.
3. Labels and ratings don't feel trustworthy.
4. There is too much commentary, and it can't be turned down.
5. Limits and paywalls.

**What coaches advise.** GM Noël Studer and FM Nate Solon broadly agree: [write down your own thinking first](https://www.newinchess.com/blog/post/how-to-review-your-game), study a few critical moments, use the engine last, [find the origin of the mistake](https://nextlevelchess.com/game-analysis-2/), and look for patterns across games.

---

## 4. What the evidence says

**Review is worth getting right.** A study of 44,213 chess.com players over six months ([*Psychological Science*, June 2026](https://doi.org/10.1177/09567976261452568)) found that deliberate practice was linked to 3.6 times the rating gain per hour of playing. A [summary of the paper](https://suchscience.net/reviewing-your-own-chess-games-beats-playing-more-of-them-data-on-44213-players-show/) puts game review at 4.41 points an hour, playing at 0.86 and puzzles at 0.73. The study is observational, so it shows a link and not a cause. I could read the abstract but not the full paper.

**The human model works.** I ran Maia-3's smallest version on 15,016 positions from November 2026 games, which it can't have been trained on:

| It said this share would play the move | This share did |
|---|---|
| 7% | 7% |
| 28% | 27% |
| 49% | 50% |
| 69% | 68% |
| 87% | 87% |

It takes about 9 ms per position on this Mac. In 189 positions with one clearly best move, it separated the moves players found from those they missed far better than the engine's evaluation gap did (0.87 against 0.57, where 0.5 is guessing).

**One game can't tell you your rating.** On 87,660 rapid games, using every move, evaluation and clock time, my estimate was within ±404 points for 80% of games. Guessing the average for everyone was only slightly worse (typical error 320 against 252). A published neural network reaches [182](https://arxiv.org/html/2409.11506v2)†, which is still too loose to present one game as a rating.

**A given accuracy score is normal for a wide range of players.** At 1300–1500 on Lichess, the middle 80% of games score between 50 and 90.

**Analysing backwards didn't help.** Lichess analyses games from the end so the engine can reuse its memory, and the research recommended it. In my test it made no measurable difference to our grades (85.7% against 85.8% in the right band), so it is not in the plan.

**Explaining quiet mistakes is the hard part.** I tried several ways of finding a reason automatically for the 162 unexplained errors in my test games, and ran the same checks on moves that were perfectly good:

| Method | Finds a "reason" for unexplained errors | Finds one for good moves too |
|---|---|---|
| Threats and material further down the line | 39% | 48% |
| Positional breakdown (king safety, mobility, pawns…) covering the loss | 43% | 32%* |

\* Same size of difference. A good move has no loss to cover.

So a plausible-sounding reason is not proof. An app that always has an answer will often be making it up. This mostly affects stronger players: with the level rules in §5.1, only 1 of your 55 flagged moves would be left without a concrete reason.

**"Why is this side better?" is easier.** Here the question is about the position and not about one move. With an edge of 0.7 to 3 pawns, we can answer about three times in four: extra material, a line that wins some, or a positional difference that both engines agree on. Above 3 pawns it is 97%.

**Re-checking only the doubtful moves does help.** A quick first pass, then a deeper look at errors and close calls, matched our Deep setting for about 60% of the work:

| Approach | False errors | Missed errors | Search per position |
|---|---|---|---|
| Fast (phone default) | 16.1% | 9.6% | 0.3M |
| Balanced (desktop default) | 11.7% | 7.7% | 1.0M |
| Deep | 8.4% | 7.5% | 3.0M |
| **Fast, then re-check the doubtful half** | **7.5%** | **7.5%** | **1.9M** |
| Flag only when three separate searches agree | 3.6% | 14.1%* | about 5M |

\* Includes the 5.9% of moves set aside as too close to call. In this last row, none of the 227 moves graded Mistake or worse turned out to be fine.

Most of the remaining disagreement sits right at a grade boundary. Only 4.6% of the desktop's flagged errors were clearly fine (a loss of 3 points or less).

---

## 5. The design

### 5.1 It fits your level

Each of your moves falls into one of these groups:

| Group | When | Where you see it |
|---|---|---|
| **Work on this** | It cost you something at your level, and either the cause is concrete or at least 1 in 4 players at your level would find a good move | Move list, graph, key moments, Retry |
| **Finer point** | Something was better, but the difference was small or few players at your level would see it | A small quiet mark in the move list, one line under the explanation, and a list at the end of the report. Never counted as an error |
| **Worth seeing** | You missed a free piece or a quick mate, but were winning anyway, so the evaluation hardly moved | Same places as a finer point, marked as a habit to build |
| **Good for your level** | You found a good move that 40% or fewer of similar players find | Credit on the move, and in "what you did well" |

**It moves with you.** Here are your same 12 games, judged as if you had other ratings:

| Rating | Flagged today | Flagged with the new rules | Shown as finer points |
|---|---|---|---|
| 550 | 6.5 per game | **4.7** | 1.8 |
| 1000 | 6.9 | **5.2** | 1.8 |
| 1500 | 7.6 | **6.3** | 1.2 |
| 2000 | 7.7 | **6.4** | 1.2 |

Even 4.7 is a lot to work on, so the guided review stops at three (§5.6).

**Setting: My level.** *Automatic* uses your rating in that game, so an old game is judged by what you were then. You can also pick a level yourself, for example one band up, or choose *Strict*. This replaces today's Grading setting.

**You also get told what you did right.** In your 12 games there were 25 good moves that most similar players miss, about two a game. Today two of them get a special mark.

### 5.2 It says why

Each flagged move answers three questions: **what happened, why it matters, and what to look for next time.** Here is your own game of 20 December, `22...f4`, where 95% winning chances became 50%:

> **Today:** This misses Rg8, which pins the queen to the king.
>
> **Planned:** You had **Rg8**. White's queen and king stand on the same file, so the rook pins the queen: it can take your rook, but it can't step off the line. You win a queen for a rook.
> *About 7 in 10 players at your level find a good move here.*
> **Look for:** a queen and king on one line, with your rook or bishop able to reach it.

And a finer point, `5.Nxe4` from another game:

> **Today:** *Inaccuracy.* This one is positional: both lines come out level in material. The engine's plan was Qxd8+, then Nxe4 and Nf3.
>
> **Planned:** *Good.* You win the pawn back.
> **Finer point:** trade queens first. After Qxd8+ their king has to take back and can't castle any more. In the game they traded first, and it was your king that lost castling.

**For good moves too.** "The engine agrees" goes away. The line says what the move does: what it attacks, protects, prevents or prepares.

**Where reasons come from,** in this order:

1. Mate.
2. Material lost, with trades counted fairly.
3. A threat that can't be met, or only at a cost. (Today's version names threats you could simply answer. That is why only 1 in 26 explained the mistake.)
4. A missed tactic whose target is really won.
5. A piece that is trapped or shut out. We don't detect this today.
6. A lasting change that can be seen on the board: castling lost, a broken pawn shield, a new passed or isolated pawn, a pawn that can no longer be defended.
7. None of these: we say the difference is small or long-term, and show the two positions side by side.

A reason is named as *the cause* only if it accounts for the damage. For number 6 I will test a stricter check: undo the change on the board and see whether the engine's score recovers. If that doesn't separate mistakes from good moves on the bench, those reasons are worded as differences ("their king can no longer castle") and never as causes.

### 5.3 "Why is this side better?"

A button on any position, including lines you try yourself. It gives up to three points in plain words, each with arrows or marked squares:

*(An illustration, not one of your games.)*

> **White is better, mostly because of king safety.**
> · Black's king is stuck in the middle and can't castle.
> · White's knight on e5 can't be chased away by a pawn.
> · Material is level.

The positional part comes from Stockfish 11, the last version that scored king safety, mobility, pawns and space separately. It is GPL like ours. I would port that part and test it against the original on thousands of positions. It is shown **only when it agrees with Stockfish 19**. When it doesn't, the answer is honest: "This advantage is tactical. Play through the line to see it."

You can also ask *What was the threat?* and *What if I play…?* Both are answered by the engine.

### 5.4 It is right

- **Two passes.** A quick pass fills the board within seconds. Errors, awards and close calls are then searched again, more deeply, before their grade is final.
- **Strong words need agreement.** Mistake, Blunder, Great and Brilliant appear only when separate searches agree. If they don't, the move gets the milder grade and the details say "close call".
- **Exact answers win.** Checkmate, repetition, the 50-move rule and the endgame tablebase override the engine. Mates in 3 or fewer are proved by trying every reply.
- **Every claim is checked by a separate search.** One that fails is dropped or replaced by a weaker true one.
- **The AI coach stays optional.** It only rewords what passed these checks.

### 5.5 Awards that mean something

| Grade | Rule |
|---|---|
| **Brilliant** | Best or nearly best after the re-check. Gives up real material that isn't simply won back and wasn't already lost. You weren't winning easily without it. No more than about 25% of players at your level would find any of the good moves. |
| **Great** | The only good move, and no more than about half of players at your level find it. This would cut the 78 in my test to roughly 16. |
| **Miss** | Your opponent slipped, and you passed up something concrete: a mate, material, or a winning position. |
| **Best to Blunder** | Same thresholds as now, applied to re-checked numbers. |

These percentages are starting values, to be tuned on the bench.

**No rating from a single game.** Accuracy is shown with the usual range for your level. An estimated level appears only across many games, as a range.

### 5.6 The review itself

1. **One screen to start:** the result, the graph, accuracy in context, one sentence on what decided the game, and one thing you did well.
2. **Three moments at most,** chosen for what they can teach you: costly, findable at your level, with a clear reason. The rest stay one tap away.
3. **Try first.** You see the position and play a move before the answer appears. "Just show me" is always there, and **Settings → Review → Try before the answer** turns it off. It syncs between your devices.
4. **One optional question:** *didn't see it*, *saw it and misjudged it*, *short of time*, or *guessed*. Moves and clocks can't reveal this.
5. **One takeaway,** tied to your own history: "Third time this month you left a piece where it could be taken."
6. **It comes back.** The position joins your missed-puzzle schedule.

**Across games,** a Patterns screen shows what costs you the most, what is fading, and which finer points are next for you. A pattern appears only once there are enough games to rule out chance.

### 5.7 Matching the basics

Your own record in the opening and where you left theory. Choosing which moves the review pauses on. Optional read-aloud, off by default. Commentary you can shorten. Sharing a moment as an image.

### 5.8 Speed

Your 12 games took 10 seconds each at today's desktop setting. The two-pass approach needs roughly 1.9 times the searching, so about 20 seconds, with first results almost at once. The human model adds about half a second. **I have no iPhone timings.** They must be measured on a real phone before we choose its settings.

## 6. How we prove it

You asked for nothing to be even slightly faulty. No engine-based review can promise that, because deeper searches keep refining the answer in some positions. What we can do is measure the error rate, publish it, and refuse to ship a change that makes it worse.

**The bench** is a permanent test set in the repository:

| Part | What it checks |
|---|---|
| 100 new games across all levels, never used for tuning | Grades and claims against a much deeper search |
| 594 Lichess player-sides (already passing) | Accuracy maths, to within rounding |
| Endgames with exact tablebase answers | No contradiction with the known result |
| Games ending in repetition or by the 50-move rule | Draws are recognised |
| Lichess puzzles with labelled themes | Tactic names |
| Good moves as a control group | A reason that also "explains" good moves is rejected |
| Your 12 games | That it reads right for a 550 player |
| Moves marked `!!` and `!` by human annotators | Brilliant and Great |
| Human-model predictions against new games | "1 in 4 players" stays true |

**What must be true before release:**

| Measure | Today | Target |
|---|---|---|
| Explanation claims that hold | 89.6% | **99%**, with no type of claim below 97% |
| Mistake or worse that is actually fine | 0.9% | **0** in the test set |
| All flagged errors that aren't | 11.7% | **5% or less** |
| Contradictions with the tablebase, or missed draws | Yes | **0** |
| Flagged moves with a concrete reason, players under 1200 | 78% (your games) | **98%** |
| The same for stronger players | 52% to 77% | Published as measured. We don't invent reasons to raise it |
| Good moves explained only by "the engine agrees" | 46% (your games) | **0** |
| Same game, same grades on Mac and iPhone | 11 test positions | Every bench game |

If the 99% claim target can't be met, we say less rather than lower the bar. ChessMess reached 97.7% partly by making fewer claims.

**In the app,** every explanation gets a "This looks wrong" button. It saves the position, and confirmed cases join the bench.

---

## 7. The build plan

Everything shared lives in `packages/core`, so the Mac and the iPhone get the same behaviour. Each step ends with something you can try.

| Step | What you get | My time |
|---|---|---|
| **0. Bench** | One command that scores the whole review | 1 h, plus 3 h of unattended engine time |
| **1. Bug fixes** | All nine bugs gone | 1½ h |
| **2. Trusted verdicts** | Two passes, agreement, "close call" | 1½ h |
| **3. Your level** | Finer points, credit for good finds, new Brilliant / Great / Miss, the *My level* setting | 2½ h |
| **4. The why** | New explanations, "Why is this side better?", every claim checked | 3 h |
| **5. The review flow** | Three moments, try first, one takeaway, on both apps | 2 h |
| **6. Patterns and publishing** | Patterns screen, the basics in §5.7, a public accuracy report | 1½ h |

That is about 13 hours of work for me, mostly engine runs and tests, plus the unattended run. It doesn't include you trying each step.

### Step 0: the bench

- Turn my scripts into `packages/core/bench` with one command, `npm run bench`.
- Start with the 36 games and your 12. The 36 already have deep reference results. Yours and the 100 new games run in the background during step 1.
- **Done when** it reproduces the numbers in this document.

### Step 1: the bug fixes

In this order, because the first three change what gets saved. Each fix starts with a test that fails today.

| Bug (§2) | What changes | Where |
|---|---|---|
| 1. Repetition | Positions carry the moves since the last capture or pawn move. When a position has already occurred twice, the engine is given that history. A game that ends in threefold repetition or by the 50-move rule scores as a draw. A game that simply continues past a repetition is not cut short. | `uci/session.ts`, `uci/terminal.ts`, `engine/jobs.ts`, the `engine` pass, both apps' engine providers |
| 2. Saved evaluations | A new key: position, 50-move counter, and any position already seen twice. Old saved evaluations are cleared once, because they don't record the counter. | `chess/position.ts`, desktop `db/schema.ts`, phone `db/sqlStore.ts` |
| 3. Tablebase | The `classify` pass reads the tablebase result. If the true result didn't change, the move is not an error; if it did, it is. Accuracy keeps using plain engine numbers, so it still matches Lichess. | `passes/classify.ts`, `classify/classify.ts` |
| 4. Fair trades | Material is always counted from before the move, so what you captured counts. | `explain/reasons.ts`, `explain/facts.ts`, `explain/bubble.ts` |
| 5. False "top move" | Only said when it is true. | `explain/bubble.ts`, `explain/validate.ts` |
| 6. False Brilliants | Not a sacrifice if the piece was lost anyway or the other good moves give up the same. | `classify/sacrifice.ts` |
| 7. Retry | One shared `judgeAttempt()` with your level applied, used by both apps. Promotion picker on desktop. | new `classify/judge.ts`, both `RetryMode.tsx` |
| 8. Miss | Needs a concrete missed chance. A slower mate in a won position becomes a note. | `classify/classify.ts` |
| 9. Accuracy | Count book and forced moves, treat mates as ±10 pawns, and use Lichess's middlegame boundary. | `passes/accuracy.ts`, `maths/`, `phase/divider.ts` |

- **Old reviews.** The phone already refreshes outdated reviews when you open them. The desktop doesn't, so I'll add it. A game reviewed before this change is searched again the first time you open it.
- **Sync.** The review format number goes up, so an older app never overwrites a newer review.
- **Done when** all nine tests pass, all 594 Lichess results match to within rounding, and nothing else on the bench gets worse.

### Results of steps 0 and 1 (23 December 2026)

All nine bugs are fixed on both apps. `npm run bench`, before and after:

| | Before | After |
|---|---|---|
| Accuracy matches Lichess (594 results) | 27% | **100%** |
| Accuracy by phase matches (1,544) | 14% | **100%** |
| Repeating a won position into a draw, called fine (80 games) | 57 | **0** |
| Endgame moves that keep the exact result, called errors (216) | 15 | **2**, both a missed mate in one, kept on purpose |
| Moves called "the engine's top move" that weren't (36 games) | 87 | **0** |
| Same, your 12 games | 17 | **0** |
| Concrete claims that hold up | 89.2% | **91.2%** |
| Brilliants awarded (36 games) | 5 | **1** |
| Misses awarded (36 games) | 72 | **32** |

Not changed, because later steps do it: moves flagged that aren't errors (11.7%, step 2), 6.5 flagged moves per game on your games (step 3), 17 of those 78 with no reason and 109 of 237 good moves with only the engine's opinion (step 4). "The threat is…" as a reason still holds only 1 time in 29; step 4 replaces it.

### Step 2: trusted verdicts

- A `recheck` pass after the quick pass picks the doubtful moves and searches them again, more deeply.
- Grades wait for it. The board shows "checking" on those moves until it finishes.
- Measure speed on your iPhone here, then set the phone's budget.
- **Done when** it meets the error-rate targets in §6 on the 100 new games.

### Results of step 2 (23 December 2026)

Built on both apps. A move is called an error only when two different searches agree. Measured on the 36 **tuning** games, using the final grade at the player's rating:

| | Before | Mac (Balanced) | Phone (Fast) | Target |
|---|---|---|---|---|
| Called an error, but isn't in a much deeper search | 13.3% | **4.1%** | **4.5%** | 5% |
| Mistake, Miss or Blunder that is actually fine | 4 of 235 | **1 of 214** | **1 of 211** | 0 |
| Real errors missed without a word | 10.1% | **8.1%** | 8.8% | – |
| Marked as a close call | – | 4.0% of moves | 4.3% | – |
| Your 12 games: first look, whole review (on the Mac) | 10 s, 11 s | **2.5 s, 23 s** | 0.9 s, 16 s | about 20 s |

- **What it costs.** Of the real errors, 17.6% are no longer called errors (10.1% before). Over half of those are marked as close calls, and they sit near the line.
- **The one that's left** gives up material, but only just enough to count.
- **Budgets changed.** The plan had 3M nodes for the re-check. That was slightly more accurate (1.8%) but took too long, so the Mac uses 2M. *Deep* uses 8M, which this reference can't score because it is no deeper itself.
- **A saved evaluation is now reused in a review only if it was made with the same budget.** Before, a game's grades could depend on what had been analysed earlier.
- **On 100 games never used for tuning** (Mac): 2.2% of flagged moves aren't errors (12 of 538), and 1 of 440 that were called a Mistake, Miss or Blunder is fine. The step's target was 5%.
- **Still open:** the speed on a real iPhone.

### Step 3: your level

- Bundle Maia-3 (10.8 MB) and run it on both apps through ONNX Runtime (MIT licence). **Risk:** I haven't confirmed that its React Native version works with our Expo version. If it doesn't, I convert the model to Apple's Core ML format and use a small native module, as we did for Stockfish.
- Check our TypeScript version of its input against the original code on 1,000 positions.
- New `level` pass that puts each move in a group from §5.1, using your rating and which site it came from.
- *My level* setting, synced. Finer points and credit in the move list, the report and the PGN export. New Brilliant, Great and Miss rules.
- Add Maia-3 to the credits, with its licence.
- **Done when** its predictions are within 3 points of what players really do, and your 12 games read right to you.

### Results of step 3 (23 December 2026)

| | Step 2 | Step 3 | Target |
|---|---|---|---|
| Your games: moves flagged | 6.0 a game | **4.1** | 4.7 or fewer |
| Your games: flagged with no concrete reason | 15 of 72 | **3 of 49** | 2% (step 4) |
| Your games: finer points, good finds | – | 3.5 and 0.8 a game | – |
| Called an error, but isn't in a much deeper search (36 tuning games) | 4.1% | **3.0%** | 5% |
| Great, on those games | 77 | **15** | about 16 |
| Human model: said against did, 600 to 2400 | – | **within 3 points** | 3 points |
| Same grades and groups on Mac and iPhone (2 games) | yes | **yes** | every game |

Of 384 real errors, 115 are shown as finer points because of the player's level, 37 weren't called errors but were marked close calls, and 37 were missed without a word. Good finds are rarer than the plan's estimate of two a game, because a move now has to be good by the strict measure too.

### Step 4: the why

- Rebuild `reasons.ts` in the order of §5.2, with the "accounts for the damage" rule.
- Add trapped pieces, lasting changes, and what good moves do.
- Tighten the tactic names: the line must win the target.
- Port Stockfish 11's positional terms to TypeScript, and add the "Why is this side better?" panel.
- A `verify` pass checks every claim. The existing word checker stays as a second gate.
- Test the undo-the-change check. **If it fails, positional causes are not claimed.**
- **Done when** 99% of claims hold on games it has never seen, and the explanation targets in §6 are met.

### Results of step 4 (23 December 2026)

Built on both apps. The first score on the 100 unseen games found faults the tuning games hadn't shown:

| | Tuning (36 games) | Unseen, first try (100 games) | Target |
|---|---|---|---|
| Claims that hold in a much deeper search | 266 of 266 | **629 of 642 (98.0%)** | 99% |
| Flagged moves with a concrete reason, rated under 1200 | – | **199 of 209 (95%)** | 98% |
| The same on your 12 games | **48 of 49 (98%)** | – | 98% |
| Good moves with only the engine's opinion | 3.2% | **2.1%** (1.1% on yours) | 0 |
| "Why is this side better?" statements true of the board | all | **all 6,683** | – |

- **What the unseen games changed.** "Nothing is lost right away" became "No piece is lost right away", because sometimes a pawn is. "Which avoids it", about a mate, is only said when the better move isn't in a hopeless position itself. Five of the first "failures" were the bench misreading a correct sentence, and are fixed there.
- **What didn't help.** Checking each claim with twice the nodes, and asking for a third search, gave the same share of true claims.
- **The final test, on another 100 unseen games: 98.0% again** (863 of 881), so the 99% target was missed. As planned, the review now says less: where a quiet mistake leads is given as "most likely". Claims still stated as fact hold 99.0% of the time on those games. Details are in [REVIEW-REPORT.md](REVIEW-REPORT.md).
- **Quiet mistakes** are explained by what they lead to. Such a difference shows up after 47% of mistakes and 16% of good moves, so it is worded as what happens, not as proof of the cause.
- **What it costs.** A full review takes about 31 s on the Mac (median of your 12 games), up from 23 s, against a target of about 20. The first look still takes 3 s. *Fast* takes 22 s.

### Step 5: the review flow

- New start screen, guided moments, try first with its setting, the optional question, the takeaway.
- Built on the existing Review and Retry screens, keeping the design rules (on the phone, one screen with no scrolling around the board).
- **Done when** it works with keyboard, touch and VoiceOver, and you have used it on real games.

### Results of step 5 (23 December 2026)

Built on both apps: the start screen, up to three guided moments, try first (with its setting), the optional question, and the takeaway. Tested with a keyboard on the Mac and by touch in the iPhone simulator. Screen-reader labels are there, but nobody has used it with VoiceOver yet, and you haven't used it on real games yet, so this step isn't done by its own definition.

### Step 6: patterns and publishing

- Patterns screen from the summaries we already store, plus the new groups.
- The basics in §5.7 and a "This looks wrong" button that saves the position.
- Publish the bench results, including every failure.

### Results of step 6 (23 December 2026)

Built on both apps: Patterns, opening records, "What's the threat?", sharing a moment as a picture, reading aloud, where Next stops, short explanations, and "This looks wrong". On the unseen games a named threat is real 172 times out of 177, and "No threat stands out" is right 265 times out of 286. The accuracy report is [REVIEW-REPORT.md](REVIEW-REPORT.md).

## 8. What I would not do

- **Copy chess.com's "Tricky" label yet.** It is two weeks old. The human model could support a version of it later.
- **Let an AI model write chess claims unchecked.** Published tests show models inventing pieces and illegal moves.
- **Show a game rating to flatter people.** It would undercut the one thing we want to be known for.
- **Add more labels.** Fewer, more reliable ones are better.
- **Guess at feelings.** We can say "you had 40 seconds left". We can't say "you panicked".

---

## 9. Decisions made

| Question | Decision (23 December) |
|---|---|
| Human model | **Maia-3.** Its AGPL licence can be combined with our GPL. Get proper advice before an App Store release. |
| Accuracy number | **Match Lichess exactly.** |
| Fewer awards | **Fine, as long as they are correct.** What matters more is insight and a review that adapts to your rating. This moved §5.1 to §5.3 to the centre of the plan. |
| Try first | **On by default,** with a switch in Settings. |

## 10. Limits of this research

- **The reference is Stockfish at greater depth, not the truth.** It is the best available outside endgames.
- **Your level results come from 12 games, all yours.** They fit you. The bench needs more players around 550 before the rules are final.
- **36 games is enough to find faults and give rough rates.** The margin on the 11.7% is 9% to 15%, and on the 89.6% it is 87% to 92%. The bench will narrow this.
- **The claim check is automatic and strict.** Some failures are wording, such as a fair trade described one-sidedly. ChessMess's figure comes from its own method, so the two are close but not identical measures.
- **The level rules are a first draft.** The 25%, 40% and three-moment limits are starting values.
- **The three false Brilliants are my own judgement** from the engine lines.
- **The Lichess games are ones where someone asked for analysis,** which may not represent all games.
- **chess.com accuracy** was compared using our Fast setting.
- **Not verified:** iPhone speed, how chess.com calculates accuracy or game rating, and anything on Reddit.

The scripts and raw results are in this session's working folder, not in the repository. Step 0 turns them into permanent tests.

## 11. Main sources

- **chess.com:** [move classification](https://support.chess.com/en/articles/8572705-how-are-moves-classified-what-is-a-blunder-or-brilliant-etc) · [how Game Review works](https://support.chess.com/en/articles/8584089-how-does-game-review-work) · [membership levels](https://support.chess.com/en/articles/8562418-what-does-each-level-of-premium-membership-get-me) · [Advanced Stats](https://www.chess.com/news/view/announcing-advanced-stats) · [Skills](https://support.chess.com/en/articles/16243840-what-are-skills-on-chess-com)
- **Lichess:** [accuracy code](https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/AccuracyPercent.scala) · [error thresholds](https://github.com/lichess-org/lila/blob/master/modules/tree/src/main/Advice.scala) · [the win-chance formula, checked on 2026 games](https://lichess.org/@/tolius/blog/blunder-mistake-or-inaccuracy-how-does-lichess-decide/lGMJZrYw) · [open database (CC0)](https://database.lichess.org/)
- **Engine:** [Stockfish 19](https://github.com/official-stockfish/Stockfish/releases/tag/sf_19) · [backward-analysis experiment](https://backscattering.de/chess/backwards-analysis/)
- **Human models:** [Maia-3](https://github.com/CSSLab/maia3) · [paper](https://arxiv.org/abs/2605.19091) · [the converted files I tested](https://huggingface.co/bqrio/maia3-onnx) · [Maia-2](https://github.com/CSSLab/maia2)
- **Research:** [brilliant moves](https://arxiv.org/html/2406.11895)† · [errors in AI chess commentary](https://arxiv.org/html/2410.20811v2)† · [testing yourself and memory](https://learninglab.psych.purdue.edu/downloads/2006/2006_Roediger_Karpicke_PsychSci.pdf)† · [difficulty, time and blunders](https://ar5iv.labs.arxiv.org/html/1606.04956)†

† Read during the research pass, not re-checked by me.
