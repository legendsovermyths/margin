# Margin

Margin is a desktop app for reviewing your chess games. Everything runs on your Mac:
- the native Stockfish engine evaluates every position;
- your games and their analysis stay in a local database.

It covers what chess.com's Game Review covers, and more:
- **Move classes:** Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder and Forced. Grading is rating-aware by default: small slips by players under 2000 are judged a little more gently, using the ratings in the game (Settings → Analysis → Grading). Accuracy is never adjusted.
- **Accuracy:** for the whole game and for each phase.
- **Eval graph:** with clock and material views.
- **Key moments.**
- **Tactic motifs** that were played, missed or allowed.
- **Time use.**
- **Material balance and pawn structure.**
- **Syzygy tablebase verdicts** in the endgame.
- **Retry your mistakes:** practise the positions where you went wrong.
- **Annotated PGN export.**
- **An analysis board** for free play and study:
  - a full move tree with variations;
  - a live multi-line engine with arrows and threat mode;
  - Masters and Lichess opening explorers;
  - tablebase moves;
  - a board editor, and loading from FEN or PGN;
  - comments, symbols and drawn arrows;
  - studies with chapters, saved locally;
  - playing against Stockfish at a chosen Elo.

  Every panel can be switched on or off.
- **A tactics trainer:**
  - 1,098,543 Lichess puzzles bundled for offline use, each solution move re-verified with Stockfish 19, plus puzzles taken from your own mistakes (extended into multi-move lines while each move stays the one clear answer);
  - after every puzzle, a "why it works" note built from checked facts: the tactic, the material won or the mate, and how much worse the next best move is;
  - choose themes (73) and a level labelled in chess.com rating terms;
  - a Glicko-2 puzzle rating;
  - stats: success rate, average solved rating, performance and time per theme, strongest and weakest themes, streaks and recent misses;
  - missed puzzles come back on a spaced-review schedule.

Explanations are built only from facts that the engine and the board produce. An optional language model may reword those explanations. Its text is shown only after a checker confirms it adds nothing that isn't in the facts.

With a model configured, an optional **coach** gives each review a short story of the game and a comment on every key moment, in a voice you choose (warm coach, dry wit, strict trainer or commentator). It may only use the engine's facts and a small, fixed list of chess principles that the game itself triggers; every sentence is checked against the facts it cites, and anything that can't be confirmed is dropped.

> The research behind the formulas and design is in [docs/RESEARCH.md](docs/RESEARCH.md). [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the code is put together.

## Setup

You need **Node 20 or newer**, **npm**, and **Stockfish**.

```sh
brew install stockfish        # Margin finds /opt/homebrew/bin/stockfish automatically
npm install
npm run dev                   # development, with hot reload
```

The first time you run Margin it looks for Stockfish in these places:
- the path saved in Settings
- `/opt/homebrew/bin`
- `/usr/local/bin`
- `/opt/local/bin`
- `/usr/bin`
- `/usr/games`
- `PATH`

If it can't find Stockfish, a setup screen shows the Homebrew command, a **Detect again** button and a **Choose binary** button. Any UCI engine binary works. The classification thresholds are tuned for Stockfish.

To build and run the production bundle:

```sh
npm run build
npm start                     # electron-vite preview of the built app
```

## Building the app

```sh
npm run package
```

This makes `dist/mac-arm64/Margin.app` and `dist/Margin-<version>-arm64.dmg` for Apple Silicon. Stockfish is copied into the app (from Homebrew, or `STOCKFISH_PATH`) together with its GPL licence, so the built app needs no setup; a Stockfish path chosen in Settings still takes precedence. There is no Apple Developer ID, so the app is signed ad hoc: it runs on the Mac that built it, and on another Mac you would open it the first time with right-click → Open. The icon is `build/icon.icns`, rendered from `build/icon-source.html`.

## Using it

1. **Library: import.** Enter your chess.com username and choose how far back to go: 3 months, 1 year or everything. Months you have already imported are checked again with ETags, so a refresh is cheap. You can also paste one or more games as PGN.
2. **Review.** Open a game and Margin starts reviewing it. Evaluations stream into the board, the eval graph and the scoresheet while it works. Re-opening a game is instant.
   - Positions are cached by FEN across all your games, so the opening positions you share between games are only evaluated once.
3. **Keyboard:**

   | Key | Action |
   |---|---|
   | `←` `→` | Step through moves |
   | `↑` `↓` | Go to the start or the end |
   | `n` `p` | Next or previous mistake |
   | `f` | Flip the board |
   | `b` | Show or hide the best-move arrow |
   | `r` | Retry your mistakes |

4. **Analysis board.** Open it from the top bar, or press `a` in Review ("Analyse from here").
   - Play moves for both sides; a move played over an existing line becomes a variation.
   - Right-click a move in the tree to promote it or delete it.
   - Draw arrows by dragging with the right mouse button.
   - The toggles above the engine panel choose what's shown: Engine, Arrows, Eval bar, Threat, Explorer, Tablebase, Notes and Coordinates. They are remembered.
   - Keys:

     | Key | Action |
     |---|---|
     | `←` `→` | Step through moves |
     | `↑` `↓` | Switch variation |
     | `space` | Play the engine's best move |
     | `e` | Turn the engine on or off |
     | `x` | Show the threat |
     | `f` | Flip the board |
     | `Delete` | Remove the move and what follows |

   - **Play from here:** practise against Stockfish at Elo 1320–2700 or full strength. The engine panel and explorer are hidden while you play.
   - **Studies** (left sidebar) save automatically and export as one multi-chapter PGN.
   - **The Lichess-players explorer** needs a free Lichess token (Settings → Analysis). The masters explorer works without one.
5. **Tactics.**
   - **Train:**
     - Pick a puzzle source (the puzzle set, or positions from your own reviewed games).
     - Pick a level: "Match my rating", one of six levels labelled with approximate chess.com rating bands, or a custom range.
     - Pick themes, and choose Rated or Casual.
     - The opponent's move plays first; then find the best move. Any checkmate counts.
     - Keys: `h` hint, `s` show solution, `r` retry, `n` next.
     - Using a hint or the solution counts as a miss.
   - **Progress:** your rating and its history, and totals. A per-theme table shows success rate, average solved rating, Elo-style performance and time, with your strongest and weakest themes picked out.
   - **Review misses:** puzzles you missed come back after 1, 3, 7, 14 and 30 days.
   - **How the chess.com numbers are worked out:** they are estimates (≈). Puzzle ratings use the Lichess scale. chess.com doesn't publish a conversion for puzzle ratings, so Margin uses a published rapid-rating regression.
6. **Settings** controls:
   - **Engine:** depth preset (Fast 0.3M, Balanced 1M or Deep 3M nodes per position), number of parallel searches, and hash size.
   - **Theme:** Study (dark) or Paper (light), ten board colours (green by default), eighteen piece sets including Margin's own two (Margin, the default, and Margin Soft), and move sounds. The sounds are generated in code with Web Audio, so no sample files are bundled.
   - **Explanations:** turn on the optional language-model rewording and store its API key.
   - **Data:** export the library as JSON, or clear all analysis.

**Optional: reworded explanations with Gemini.** By default Margin calls `gemini-4-hydrogen` through **Vertex AI** with a Google Cloud service account, the same way Metis does: an RS256 JWT is exchanged for an OAuth token, which is cached until shortly before it expires.
1. Open Settings → Explanations.
2. Click **Choose JSON file**, or **Paste JSON**, and supply the service-account key. Alternatively, launch Margin with `VERTEX_AI_SERVICE_ACCOUNT` set, which is the variable Metis uses.
3. Click **Test**, then switch rewording **On**.

The Gemini API with an API key is also supported as a second provider. The model name can be changed.

Credentials are encrypted with macOS `safeStorage`, and only the main process reads them. If the model's wording mentions any move, square, piece, number, class word or chess idea that isn't in the facts, or drops the sign of an evaluation, Margin throws that wording away and shows the original explanation.

## Tests

```sh
npm test                      # unit tests (Vitest), plus an integration test against the real Stockfish binary
npm run typecheck
npm run lint
npm run test:e2e              # builds, then drives the Electron app with Playwright
CHESSCOM_USER=magnuscarlsen npx playwright test -g chess.com   # optional: imports from the live chess.com API
VERTEX_AI_SERVICE_ACCOUNT="$(cat key.json)" npx vitest run tests/integration/vertex-live   # optional: live gemini-4-hydrogen call
```

- **Unit tests** cover:
  - UCI parsing;
  - win% and accuracy, including weighting and harmonic means;
  - classification thresholds and edge cases, plus Brilliant, Great, Miss, Book, Forced and the mate rules;
  - static exchange evaluation (SEE);
  - the phase divider;
  - clock and time-control parsing;
  - PGN parsing;
  - tactic motifs;
  - the explanation templates and validator, including a matrix of claims it must reject;
  - the language-model gate, with a mocked provider;
  - the pass runner (DAG ordering and caching);
  - the annotated PGN export, checked by parsing it back.
- **The integration test** analyses a real chess.com blitz game end to end, checks that every generated explanation passes the validator, and checks that evaluations are reproducible.
- **The end-to-end smoke test** walks through the app with an isolated profile:
  1. imports a PGN;
  2. reviews the game;
  3. opens every tab;
  4. enters Retry mode.

  It saves screenshots to `test-results/screens/`.

## Where data lives

| What | Where | Notes |
|---|---|---|
| Games, plies, evaluations, analysis and summaries | IndexedDB (Dexie) under `~/Library/Application Support/Margin/` | |
| Settings | `settings.json` in the same folder | |
| Vertex AI service account | `vertex-service-account.bin` in the same folder | Encrypted with `safeStorage` |
| Gemini API key | `llm-key.bin` in the same folder | Encrypted with `safeStorage` |

Settings → Data → **Export JSON** backs up your library.

## Architecture in brief

```
main (Node)       Stockfish pool over UCI · chess.com & tablebase clients · Gemini (Vertex AI / API key) · settings/secrets
preload           typed contextBridge API (window.margin), channels only
renderer (React)  UI · Dexie database · analysis pipeline (pure TS passes in src/core)
```

- **Security.** `contextIsolation`, `sandbox`, no Node in the renderer, and a strict CSP with no remote connects. Every outbound request goes through the main process, and every IPC payload is validated with zod.
- **Engine.** One single-threaded Stockfish per core, with the hash cleared before each position and a fixed node budget. This makes analyses reproducible: re-reviewing a game gives the same classifications.
- **Pipeline.** Analysis is a DAG of versioned passes:
  - `engine`
  - `winprob`
  - `opening`
  - `phase`
  - `material`
  - `tablebase`
  - `classify`
  - `accuracy`
  - `tactics`
  - `time`
  - `keyMoments`
  - `explain`
  - `summary`

  Each output is cached per game, and the cache entry is stamped with the pass version and the versions of its inputs.
- **Extensions.** Features register as plugins (`src/renderer/plugins`). A plugin contributes passes, Review tabs and top-level screens. The `summary` pass writes one `gameSummary` row per game for cross-game insights.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the IPC contract, data model, pass inputs and outputs, classification rules and extension guide.

## Known gaps

- **Accuracy** follows the published Lichess method. It runs close to chess.com's figures but doesn't match them exactly, because chess.com's CAPS2 formula is private. On the integration-test game, chess.com gave White 77.5 and Black 91.7; Margin gave 85.5 and 93.3 at 150k nodes per position.
- **Not built:**
  - estimated game rating, because we have no dataset to calibrate it against;
  - Lichess as a game source;
  - insights across games (M5).

  The extension points for these are in place.
- **Retry mode (in Review) always promotes to a queen.** The analysis board and the tactics trainer let you choose the piece.
- **King safety and piece activity heuristics are not shown.** Pawn structure, the bishop pair and other material imbalances are.
- **Tablebase lookups** use the public `tablebase.lichess.ovh` API, so they need a network connection. At most 60 positions are probed per game.

## Rebuilding the puzzle set

`resources/puzzles/puzzles.tsv.gz` is generated from the Lichess puzzle database, which is CC0:

```sh
curl -LO https://database.lichess.org/lichess_db_puzzle.csv.zst && zstd -d lichess_db_puzzle.csv.zst
python3 scripts/build-puzzles.py select lichess_db_puzzle.csv candidates.tsv 1100000
python3 scripts/verify-puzzles.py candidates.tsv verified.tsv      # Stockfish 19, all cores, several hours; resumable
python3 scripts/build-puzzles.py pack candidates.tsv verified.tsv 1100000
```

Verification can be stopped and resumed at any time, and `pack` works on whatever has been verified so far. The selection and verification rules are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §10.

## Licence

GPL-3.0-or-later. Stockfish, chessground and chessops are GPL-3.0. Piece sets come from Lichess under their own licences; see `src/renderer/assets/pieces/LICENSES.md`. Four of them (staunty, california, cardinal, maestro) are CC BY-NC-SA, which allows personal, non-commercial use only. The opening names come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0). The Lichess and Chesskit formulas are re-implemented from their published descriptions, not copied.
