# Margin

A desktop chess app for reviewing your games, analysing positions and training tactics. It runs Stockfish 19 on your own Mac, and your games and analysis stay there unless you sign in to sync them between devices.

![Reviewing a game](docs/screenshots/review.png)

## What it does

- **Game review.** Every move is graded, from Brilliant to Blunder, and gets a coach bubble saying what it does: "You develop your bishop, but it blocks your d-pawn." You get accuracy for the game and each phase, an evaluation graph with clock and material views, key moments, the tactics that were played, missed or allowed, time use, and tablebase verdicts in endgames. Each move comes with an explanation built from what the engine and the board actually show, and every mistake says why: the threat it ignored, the piece it left loose, the line it opened, or what the opponent now threatens. Move a piece at any point to try your own line, with a live evaluation and Stockfish's best line, without leaving the review.
- **How the game went.** Each review opens with the story of the game: what it was about, where it turned, your best stretch and what cost you most, including slides in which no single move was a mistake. It comes in chapters you can open on the board. When you're signed in, an AI model tells it more naturally, and its text is checked against the review before you see it.
- **Your journey.** Your chess.com rating and milestones, how you play next to players at your level, your results split every way, and one habit to work on, with your daily puzzles following it. It only calls a difference a difference when it is more than chance.
- **Analysis board.** Variations with full undo, a live engine with arrows and threats, engine lines you can look through on the board, an explanation of any move in any position, an opening explorer with your own games in it, tablebase moves, a piece inspector, a board editor, notes, bookmarks, studies you can practise, and games against Stockfish at a set strength.
- **Tactics.** One button for today's training: a list chosen for you each day, 15–20 minutes long, from your own mistakes, your weakest tactics and puzzles you missed, at your level. Leave at any move and carry on there, on another device too. Behind it, 1,098,543 puzzles from Lichess, every solution re-checked with Stockfish 19, plus puzzles made from your own mistakes. Every wrong move is answered on the board with the reason it fails. Or practise what you choose: themes, defence, a rush, or positions where nobody tells you if there is a tactic. Progress shows the tactics you know in puzzles but still miss in games.
- **Imports** from chess.com by username, or paste PGN.
- **Sync, if you want it.** Sign in with a code sent to your email to keep games, reviews, puzzles, studies and preferences the same on every device. Without an account everything stays on your computer.

![The report](docs/screenshots/report.png)

![A solved puzzle with the reason it works](docs/screenshots/tactics.png)

![The analysis board](docs/screenshots/analysis.png)

## Install

Margin is built for macOS on Apple Silicon. To build it you need Node 22 or newer (`brew install node@22`) and Stockfish:

```sh
brew install stockfish
npm install
npm run package
```

Open `apps/desktop/dist/Margin-0.1.0-arm64.dmg` and drag Margin to Applications. Stockfish is bundled inside the app. The app isn't notarised, so on a Mac other than the one that built it, open it the first time with right-click → Open.

To run from source instead: `npm run dev`.

## Getting started

1. In **Settings**, enter your chess.com username.
2. In **Library**, import your games, or paste a PGN.
3. Open a game. Use `←` `→` to step through it, `n` `p` to jump between mistakes, and `r` to retry the positions you got wrong.

[docs/USING.md](docs/USING.md) has the full guide, including keyboard shortcuts.

## Documentation

- [Using Margin](docs/USING.md)
- [Development](docs/DEVELOPMENT.md): running from source, tests, building, the puzzle set
- [How Margin works](docs/HOW-IT-WORKS.md): a short tour of the parts and of what happens in a review
- [How the review was built and tested](docs/HOW-IT-WAS-BUILT.md)
- [Architecture](docs/ARCHITECTURE.md): the engine setup, the analysis pipeline, the grading rules, and how explanations are checked
- [Sync](docs/SYNC.md): what syncs, how conflicts resolve, and the data formats
- [Research notes](docs/RESEARCH.md)
- [Review accuracy](docs/REVIEW-REPORT.md): how often the review is right, measured on games it had never seen
- [Review plan](docs/REVIEW-PLAN.md): how game review was designed, and the measurements behind it

## Credits and licence

Margin is released under the GPL-3.0-or-later.

- [Stockfish](https://stockfishchess.org) (GPL-3.0), [chessground](https://github.com/lichess-org/chessground) and [chessops](https://github.com/niklasf/chessops) (GPL-3.0).
- Puzzles and opening names from [Lichess](https://database.lichess.org) (CC0). Tablebase and opening-explorer data from the Lichess APIs.
- Piece sets from Lichess contributors under their own licences, listed in `apps/desktop/src/renderer/assets/pieces/LICENSES.md`. Several are CC BY-NC-SA, which allows non-commercial use only. Margin's own two sets are based on MPChess by Maxime Chupin (GPL-3.0).
- [Stockfish 11](https://github.com/official-stockfish/Stockfish/tree/sf_11) (GPL-3.0): its hand-written evaluation, ported to TypeScript, puts words to why a position is better.
- [Maia-3](https://github.com/CSSLab/maia3) by the University of Toronto's CSSLab (AGPL-3.0) predicts what players at each level find. It runs on [ONNX Runtime](https://onnxruntime.ai) (MIT) on the Mac and Core ML on the iPhone.
- Piece sounds from a recording by [JJTaynos](https://freesound.org/people/JJTaynos/sounds/733927/) (CC0).
- The win-percentage and accuracy formulas follow the descriptions Lichess publishes. The game phases are ported from [scalachess](https://github.com/lichess-org/scalachess) (MIT).
