# Using Margin

## Library

- **Import from chess.com.** Enter your username and choose how far back to go: 3 months, 1 year or everything. Months you already have are re-checked cheaply, so refreshing is quick.
- **Paste PGN.** One game or many.
- Set your chess.com username in Settings so Margin knows which side you played.

## Drawing on the board

On every board (Review, Retry, Tactics and Analysis), right-drag draws an arrow and right-click circles a square. Hold Shift for red, Alt for blue, or both for yellow; drawing the same arrow again removes it, and a left click clears them all. On Review, Retry and Tactics your drawings clear when the position changes. On the analysis board they are saved with the move and exported in the PGN.

## Patterns

After five of your own reviewed games, **Patterns** (on the iPhone: You → Patterns) shows what keeps coming back: the habits that cost you the most, what is getting better, the next step up from your finer points, when mistakes come, and your results by opening. Each pattern links to the moves behind it. A habit counts when it is in at least three games and one in five; "more" or "less often lately" is only said when chance alone would rarely explain it. Reviews made by an older version don't say why each mistake happened; **Update** brings them up to date (reviews made at another depth are left for the device that made them).

## Reviewing a game

Open a game and the review starts. Evaluations fill in the board, the graph and the move list as they arrive. Opening a reviewed game again is instant, and positions shared between your games are only analysed once.

A finished review opens with a short summary: the result, what decided the game, your accuracy next to what is usual at your level, and one thing you did well.

**Go through 3 moments** takes you to the mistakes that can teach you the most: costly, findable at your level, with a clear reason. At each one you play your own move first, then see the answer and why. **Just show me** (`s`) skips the guessing, and Settings → Review → Try before the answer turns it off for good. You can say what happened (*didn't see it*, *misjudged it*, *short of time*, *guessed*), or skip that. At the end you get one habit to take away. Positions you didn't find come back in Tactics after 1, 3, 7, 14 and 30 days. `Enter` moves on, `Esc` leaves. When nothing was a mistake for your level, it offers your costliest finer points instead.

Every move gets a coach bubble: a headline like "Bd6 is good", the evaluation, and a sentence about what the move does. It talks to you about your moves and about "your opponent" for theirs (set your chess.com username so it knows which side you played). The sentence covers, in this order of importance: mates, material won or lost, a missed chance, a tactic, and everyday ideas such as developing a piece, castling, a centre pawn, blocking your own centre pawn, bringing the queen out early, moving a piece twice, a king walk, attacking, protecting, retreating, trading, passed pawns and an active king in the endgame. Everything it says comes from the board and the engine, and a claim such as "wins the knight" is only made when several separate searches agree. Quiet moves are described by what they do. On your own mistakes a last line, **Next time**, gives one habit that would have caught it.

**Why is White better?** Under the bubble, this question opens a few plain points about the position on the board: material, a king in danger, a passed pawn, pieces with nothing protecting them, more room. Point at one and it is drawn on the board. It works for lines you try yourself too. When nothing you can see explains the advantage, it says so and shows the moves instead.

**What's the threat?** says what your opponent can win: what they can play now, or, on your turn, what they would do with another move. It searches twice, and when the two disagree it says it isn't sure.

**Copy as image** puts the board and the explanation on the clipboard (on the iPhone, **Share this moment as a picture** in the menu). **This looks wrong** keeps the move, what Margin said and your note in Settings → Review → Reports, where you can export them. Nothing is sent anywhere.

Settings → Review also chooses which moves **Next** stops at, shortens explanations to the sentence alone, and can read them aloud.

Under the bubble: **Show idea** draws what the sentence describes on the board, **Best** shows the better move on errors, **Retry** lets you replay your mistakes, and **Next** jumps to the next key moment.

| Key | Action |
|---|---|
| `←` `→` | Step through moves |
| `↑` `↓` | Start or end of the game |
| `n` `p` | Next or previous mistake |
| `f` | Flip the board |
| `b` | Show or hide the best-move arrow |
| `i` | Show the idea on the board |
| `w` | Why is this side better? |
| `x` | What's the threat? |
| `Enter` | Next key moment |
| `r` | Retry your mistakes |
| `a` | Open the position, and any line you are trying, on the analysis board |

**Trying your own moves.** Move a piece on the board at any point. If it is the move that was played, the review just steps forward. Anything else starts a line that was not played in the game: the board gets a thin red frame, the coach steps aside, and the panel shows your line, the live evaluation and Stockfish's best line, with one sentence on how the evaluation changed and what the top move was. The clocks and material count are hidden because they belong to the game. `←` `→` walk the line, `space` plays the engine's move, and `Esc`, **Back to game** or clicking any game move returns to the game. **Open in analysis board** takes the line along as a variation, and **Back to review** there brings you back.

The tabs under the graph:

- **Report:** accuracy for each side and each phase, move counts, the opening and the result. With the coach on, a short story of the game sits at the top.
- **Key moments:** the turning points, missed chances and only-moves.
- **Tactics:** forks, pins, skewers and other motifs that were played, missed or allowed.
- **Time:** time per move, long thinks, quick mistakes and time trouble.
- **Material:** material balance and pawn structure over the game.
- **Endgame:** tablebase verdicts once seven or fewer pieces are left.

**Your level.** Moves are judged by what players at your rating do. An error counts when you can point at what it cost (a piece, a mate), or when players like you would often have found better. Everything else that could be improved is a **finer point**: a small dot in the move list, a line under the explanation, and a list in the report. It never counts as an error. A **+** marks a good move that most players at your level miss. Change whose standard you are judged by in Settings → Review → My level: Automatic follows your rating in each game, a number holds you to that level, and Strict lets nothing off. Accuracy never changes.

A move that leaves a piece to be taken is at least a Mistake, and losing a rook or the queen that way is a Blunder, even in a position that was already lost. When the piece was going to be lost whatever was played, the move keeps its grade and the explanation says so.

With seven pieces or fewer the exact result is known, and it decides: a move that keeps a win or a draw is never an error. Repeating moves into a draw when you were winning is, and the explanation says so.

**Checking.** Margin first takes a quick look at the whole game, then searches every move that might be a mistake again, more deeply and in two different ways. A small ring marks the moves still being checked. A move is only called an error when both searches agree. When they don't, it isn't, and the explanation says it was a close call and what may have been a little better.

**Accuracy** is worked out exactly as on Lichess, so the same evaluations give the same numbers, for the game and for each phase. It doesn't match chess.com's, which come from a private formula.

**Retry** grades your new move the same way the review does. A move is right when it rates Excellent or better.

**After an update** that corrects the review, a game you reviewed before is reviewed again the first time you open it.

## Analysis board

- Play moves for both sides. A move played over an existing line becomes a variation. Right-click a move in the tree to promote or delete it.
- Arrows and circles you draw are saved with the move.
- The toggles above the panel choose what's shown: Engine, Arrows, Eval bar, Threat, Explorer, Tablebase, Notes and Coordinates.
- **Play from here:** play the position against Stockfish at Elo 1320–2700 or full strength.
- **Studies** in the left sidebar save automatically and export as one PGN.
- The **Lichess players** explorer needs a free Lichess token (Settings → Analysis). The **Masters** explorer works without one.

| Key | Action |
|---|---|
| `←` `→` | Step through moves |
| `↑` `↓` | Switch variation |
| `space` | Play the engine's best move |
| `e` | Engine on or off |
| `x` | Show the threat |
| `f` | Flip the board |
| `Delete` | Remove the move and what follows |

## Tactics

- **Train.** Choose the puzzle set or positions from your own games, a level (matched to your rating, one of six bands shown in approximate chess.com ratings, or a custom range), themes, and Rated or Casual. The opponent moves first, then you find the best move. Any checkmate counts.
- After each puzzle, a short note explains why the solution works: the tactic, what it wins, and how much worse the next best move is.
- Puzzles from your games come from your mistakes where one move was clearly best, and continue for as long as each next move is the only good one.
- **Progress:** your puzzle rating over time, success by theme, and your strongest and weakest themes.
- **Review misses:** missed puzzles come back after 1, 3, 7, 14 and 30 days.

Keys: `h` hint, `s` show solution, `r` retry, `n` next. A hint or the solution counts as a miss.

## The coach (optional)

With a Gemini model set up, each review gets a short story of the game, a comment on each key moment, and every move's bubble reworded in the voice you pick: warm coach, dry wit, strict trainer or commentator. Without a model, the bubbles still use the voice you pick, from fixed wording. The coach can only use what the engine and the board established, plus a small fixed list of chess principles that the game itself triggers. Every sentence is checked against those facts, and anything that can't be confirmed is dropped.

To set it up:

1. Open Settings → Explanations.
2. Choose **Vertex AI** and import or paste a Google Cloud service-account JSON. You can also launch Margin with `VERTEX_AI_SERVICE_ACCOUNT` set to that JSON. A Gemini API key works too (provider: Gemini API).
3. Press **Test**, then turn **Reword with a model** on and pick a **Coach** voice.

The default model is `gemini-4-hydrogen`. Credentials are encrypted on your Mac and only used by the app's main process. The same model also rewords move explanations, under the same checks.

## Settings

- **Engine:** depth (Fast, Balanced or Deep), parallel searches and hash size.
- **Appearance:** Study (dark) or Paper (light), ten boards, eighteen piece sets, and move sounds.
- **Analysis:** grading and the Lichess token.
- **Explanations:** the model, its credential and the coach.
- **Account:** optional sign-in to sync between devices (see below).
- **Data:** export your library as JSON or clear all analysis.

## Syncing between devices (optional)

In Settings → Account, sign in with your email (open the link Margin emails you on the same computer, or type its code) or with Google. These then stay the same on every device signed in to the account:
- your games and their reviews (grades, accuracy, coach text and the evaluations, so a game opens without running Stockfish again);
- puzzle attempts, rating and missed-puzzle reviews;
- studies;
- preferences.

Credentials and engine settings stay on each computer.

The top bar shows "Synced", "Syncing" or "Offline". Changes made offline are sent when the connection is back. Signing out keeps everything on the computer. **Delete account** removes your account and everything stored in the cloud, but not what is on the computer.
