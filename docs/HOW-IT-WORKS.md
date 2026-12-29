# How Margin works

A short tour. [ARCHITECTURE.md](ARCHITECTURE.md) has the exact rules, formulas and tables.

## The parts

Margin is two apps that share most of their code.

| Folder | What it is |
|---|---|
| `packages/core` | The chess. Grading, explanations, tactics, openings, puzzles. It knows nothing about screens or databases. |
| `packages/app` | What both apps need around the chess: sync, puzzle sessions, the analysis board's state. |
| `apps/desktop` | The Mac app (Electron and React). |
| `apps/mobile` | The iPhone and iPad app (React Native). |

Because the chess lives in one place, both apps give a move the same grade and the same explanation, as long as they use the same depth setting. The Mac starts on Balanced and the iPhone on Fast.

Two programs do the thinking:

- **Stockfish 19** finds the best moves. On the Mac, several copies run beside the app. On the iPhone it is built into the app.
- **Maia-3** predicts what people do. Given a position and a rating, it says how likely each move is. It was trained on human games.

Everything runs on your device. The app goes online to import games, to look up openings and endgames, and, if you sign in, to sync and to have an AI model tell how each game went.

## What happens when you review a game

Take move 15 of one of your games. Your opponent has just played Qf3, attacking your pawn on d5, and you play a5.

1. **A quick look.** Stockfish spends a moment on every position. This draws the graph and settles the moves that are clearly fine.
2. **A longer look.** Every doubtful move is searched again, much more deeply. Here, a5 loses the d5 pawn.
3. **A second opinion.** For a close verdict, Stockfish compares just two moves: the best one and yours. A move is called an error only if both searches say so. If they disagree, Margin says it's a close call.
4. **Your level.** Maia says about 3 in 10 players at your rating would find a good move here, so it's fair to call this a mistake. If hardly anyone would find that or anything else much better, and nothing concrete was lost, it becomes a "finer point" instead.
5. **The reason.** Margin looks at the board and at Stockfish's lines for a cause: a piece left unprotected, a threat ignored, a fork missed.
6. **A check.** Before it says "Qxd5 wins the pawn", it searches that move by itself. If the searches don't agree, it says something weaker or nothing.
7. **The words.** The result is put into a sentence:

   > Qf3 attacked the pawn on d5, and a5 doesn't deal with it: Qxd5+ wins it with check. Better was c6, which protects it.

The sentences are templates filled in with facts. No language model writes them. The one exception is the story at the top of the review. Margin finds the chapters of the game and can tell them itself. If you're signed in, an AI model tells them. It gets only those facts, never the moves, has to say which fact each sentence rests on, and its text is thrown away if it says anything Margin can't confirm.

In the code, each step is a *pass* in `packages/core/pipeline/passes`. A pass says which other passes it needs, and its result is saved. When the rules change, only the passes that changed, and those that depend on them, run again.

## "Why is White better?"

Stockfish 19 gives a number, not reasons. The reasons come from Stockfish 11, the last version scored by hand-written rules such as king safety, open files and weak pawns. Those rules are rewritten in TypeScript in `packages/core/positional`. They are only used for words. The number always comes from Stockfish 19.

## The rest of the app

- **Guided review** picks up to three moments: costly, findable at your level, and with a clear reason. The ones you miss come back as puzzles.
- **Patterns** counts what keeps going wrong across your games.
- **The analysis board** explains any move using the same rules. You're waiting for the answer there, so it skips the second opinion and the extra check, and is a little less certain than a review.
- **Tactics** uses puzzles from Lichess and positions from your own games.

## Where things are kept

Games, reviews and puzzles are in a database on your device: IndexedDB on the Mac, SQLite on the iPhone. The app always reads from there, so it works offline.

If you sign in, changes are copied to a Supabase database and from there to your other devices. When two devices disagree, the newer change wins. A review made with newer rules beats one made with older rules. Passwords, keys and engine settings are never synced. [SYNC.md](SYNC.md) has the details.

## Where to start reading

| To change | Look in |
|---|---|
| How moves are graded | `packages/core/classify` |
| What counts at your level | `packages/core/level` |
| Why a move was wrong | `packages/core/explain/reasons.ts` |
| How it is worded | `packages/core/explain/bubble.ts` |
| How a game is told | `packages/core/story` |
| How you play, next to your level | `packages/core/play` |
| Ratings and milestones | `packages/core/journey` |
| What to work on, and the week | `packages/core/coach` |
| The order of the steps | `packages/core/pipeline/passes` |
| The review screen | `features/review` in each app |
