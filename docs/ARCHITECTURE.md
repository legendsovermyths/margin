# Margin architecture

This document describes how Margin is built today: the process model, the IPC contract, the data model, the analysis pipeline, the classification rules, the explanation layer, the design system, and the extension points for future features.

## 1. Process model

| Process | Code | Responsibilities |
|---|---|---|
| **Main** (Node) | `src/main` | Runs the Stockfish pool (`engine/`), the chess.com and tablebase HTTP clients (`net/`), and the language-model providers (`llm/`). Holds settings and secrets (`settings/`), owns window security, and serves the native dialogs. |
| **Preload** | `src/preload` | Exposes `window.margin` (type `MarginApi`) through `contextBridge`. It imports only the channel constants, so it stays valid under `sandbox: true`. |
| **Renderer** (React) | `src/renderer` | The UI, the Dexie database, and the analysis manager. The analysis manager runs the pipeline. |
| **Core** (pure TypeScript) | `src/core` | Chess logic, maths, classification, tactics, explanations, export and the pipeline. It imports nothing from Electron or the DOM, so it is unit-tested under Node and shared by main and renderer. |

The BrowserWindow is locked down:
- `contextIsolation`, `sandbox` and no `nodeIntegration`;
- navigation and new windows are blocked;
- all permission requests are denied.

The renderer's CSP is `default-src 'self'`. All network traffic goes through the main process, which sends a `User-Agent`, applies timeouts and backs off on 429 and 5xx responses.

## 2. IPC contract (`src/shared/ipc.ts`, `src/shared/channels.ts`)

Every request is validated in main with zod before it is handled.

| API | Request | Response / events |
|---|---|---|
| `engine.status()` | none | `EngineStatus` |
| `engine.detect()` | none | Checks the candidate paths with a UCI handshake, then returns `EngineStatus` |
| `engine.setBinary(path)` / `pickBinary()` | a path, or a native dialog | `EngineStatus` |
| `engine.analyse(job)` | `{ jobId, positions[{fen, fenKey}], limits{nodes\|depth\|movetimeMs}, multipv }` | Events: `engine:result {jobId, index, fenKey, eval}`, `engine:progress {done, total, nps}`, `engine:jobDone {status}` |
| `engine.cancel(jobId)` | | |
| `chesscom.archives(username)` | | `{status:'ok', urls[]}` |
| `chesscom.month({url, etag?})` | | `{status:'ok', games, etag}` \| `{status:'not-modified'}` |
| `tablebase.probe(fen)` | | `TablebaseResult \| null` (positions with 7 pieces or fewer) |
| `llm.rephrase({facts, template})` | | `ok` \| `rejected` \| `error` \| `disabled`. Main validates the text before returning it. |
| `settings.get/set/setApiKey` | | `Settings`. The key itself is never returned, only `hasKey`. |
| `app.info/openExternal/saveFile` | | `openExternal` only opens allow-listed https hosts. |

## 3. Engine

`EngineService` keeps a pool of `UciProcess` workers. The pool size comes from the **Parallel searches** setting, and the default is one less than the number of cores. Each worker is configured with:

```
Threads 1, Hash = total/N, MultiPV 3, UCI_ShowWDL true
```

For every position, a worker runs this sequence:

```
ucinewgame → isready → position fen … → go nodes N
```

That gives a single-threaded search from a clean hash with a fixed node budget, so **results are deterministic**. Multi-threaded search was dropped because, at the same node budget, it gave different classifications on different runs.

Other behaviour:
- **Terminal positions** (checkmate, stalemate, insufficient material) get synthetic evaluations and never reach the engine (`core/uci/terminal.ts`).
- **Parsing** (`core/uci/parse.ts`):
  - It keeps the last exact-score `info` line per `multipv`.
  - It ignores bound lines and lines from much shallower iterations.
  - It converts scores to White's point of view.
  - `mate 0` maps to a decisive sentinel score.
- **Crashes:** if a worker dies, the service restarts it once and retries the position. A cancelled job sends `stop` to every worker.

In the renderer, `engine/nativeProvider.ts` sits between the pipeline and main:
1. It checks the shared position cache in Dexie. An entry counts as a hit when the engine version matches and it has at least as many nodes and as many MultiPV lines as requested.
2. It removes repeated positions.
3. It sends only the positions that are still missing.
4. It writes each new evaluation to the cache as it arrives.

## 4. Data model (Dexie, `src/renderer/db/schema.ts`)

| Table | Key | Contents |
|---|---|---|
| `games` | `id` (`chesscom:<uuid>` or `pgn:<hash>`) | Players, result, termination, `TimeControl`, `timeClass`, `playedAt`, `initialFen`, `pgn`, `headers`, `myColor`, `analysedAt`, `analysedWith` |
| `plies` | `[gameId+index]` | `san`, `uci` (standard castling notation), the FEN and fenKey before and after the move, `clockMs`, `timeSpentMs`, the check, capture, promotion and castle flags, `legalMoveCount` |
| `positions` | `fenKey` (the first four FEN fields) | Up to three `EngineEval`s, shared by all games |
| `annotations` | `[gameId+passId]` | `{passVersion, stamp, data}`. Pass outputs are stored once per game; per-ply values are arrays inside `data`. |
| `gameSummary` | `gameId` | One materialised row per game for cross-game queries (see §9) |
| `archives` | `url` | The chess.com month's ETag, when it was fetched, and its game count |
| `tablebase` | `fenKey` | Cached Syzygy results |
| `explanations` | `[gameId+plyIndex]` | Validated language-model rewordings, with the model and the template they came from |

Why IndexedDB rather than SQLite:
- It needs no native module.
- Passes run in the renderer and can write directly with reactive `liveQuery`.
- Cross-game queries read the indexed `gameSummary` table.

## 5. Analysis pipeline (`src/core/pipeline`)

```ts
interface AnalysisPass<T> { id; version; requires: string[]; label; cacheKey?(ctx): string; run(ctx): Promise<T> }
```

`runPipeline` orders the passes by their dependencies, rejecting cycles and unknown ids.

**Caching.** Each pass output is stored with a stamp built from:
- the pass's `version`;
- its `cacheKey` (for example, the engine node budget);
- the stamps of the passes it requires.

A pass runs again when its stamp changes or when one of its required passes ran again in this run. A pass can only read outputs it has declared in `requires`.

**Progress** streams to the top bar and to the Review screen.

| Pass | Requires | Output |
|---|---|---|
| `engine` | none | `evals[0..N]`. Position *i* is the position before ply *i*. |
| `winprob` | engine | `winsWhite[]` and `cpWhite[]` for each position |
| `opening` | none | `{opening{eco,name}, lastBookPly, inBook[]}`. The book is all prefixes of the lichess-org/chess-openings lines. Once a game leaves the book it never re-enters it. |
| `phase` | none | `{middlegameStart, endgameStart, phases[]}` |
| `material` | phase | The balance series, captured pieces by role, imbalance spans that last two plies or more, and pawn structure (isolated, doubled, passed) at the phase boundaries |
| `tablebase` | none | Probes for positions with 7 pieces or fewer and no castling rights (up to 60). Gives per-ply categories from the mover's point of view, plus the moves that changed the theoretical result. |
| `classify` | engine, opening | One `Classification` per ply (see §6) |
| `accuracy` | winprob, classify, phase | Accuracy per move, per game, by phase and by side; class counts; average win% lost |
| `tactics` | engine, classify | Motifs that were `played`, `missed` (the best move at an error) and `allowed` (the opponent's best reply after an error) |
| `time` | classify, phase | Time spent, clocks, totals, longest thinks (with critical positions marked), fast errors under 2 s, time trouble (under max(10 s, 10% of base)), and average time by phase |
| `keyMoments` | winprob, classify, tablebase | Up to 8 moments, each `{ply, kind, magnitude}`, with no two on adjacent plies |
| `explain` | engine, classify, tactics, phase, opening, tablebase | `facts[]` and `text[]` (the template text) |
| `summary` | accuracy, opening, classify, time, tactics, phase | A `GameSummary` |

## 6. Formulas and classification

**Win%** (the Lichess logistic curve, re-implemented):

```
50 + 50·(2/(1+e^(−0.00368208·cp)) − 1)
```

- `cp` is clamped to ±1000.
- A forced mate counts as 100 or 0.

**Move accuracy**, where Δ is the mover's drop in win%:

```
103.1668·e^(−0.04354·Δ) − 2.1669
```

- The result is clamped to 0–100.
- A move that doesn't lose win% scores 100.

**Game accuracy**, for each colour, is the mean of two numbers:
- the volatility-weighted mean. The weight is the standard deviation of White's win% over a window of `clamp(N/10, 2, 8)` positions ending after the move, clamped to 0.5–12;
- the harmonic mean, with each value floored at 1.

Book and Forced moves are excluded. Accuracy by phase uses the same formula on that phase's plies.

**Classification** (`core/classify/classify.ts`). `loss` is the expected points lost: `max(0, bestWin − afterWin)/100`, from the mover's point of view.

The rules apply in this order:
1. **Forced:** there was only one legal move.
2. **Book:** the move is part of the opening book.
3. **Base class** from `loss`:

   | Loss | Class |
   |---|---|
   | ≤ 0.001 | Best |
   | ≤ 0.02 | Excellent |
   | ≤ 0.05 | Good |
   | ≤ 0.10 | Inaccuracy |
   | ≤ 0.20 | Mistake |
   | more | Blunder |

   - The engine's top move is always **Best**.
   - Each threshold can be multiplied by an optional `thresholdScale` (for rating scaling).
4. **Mate rules:**
   - A slower mate is Excellent, not Best.
   - Losing a forced mate while still at 97% or better is at most an Inaccuracy.
   - When a move allows a forced mate, `ALLOWS_MATE` is recorded.
5. **Brilliant.** All of these must hold:
   - the loss is ≤ 0.02;
   - the move isn't a promotion;
   - the best line wasn't already decided (under 97% and over 3%);
   - after the move, the mover is at 50% or better;
   - the move is a **real sacrifice** (`classify/sacrifice.ts`). That means one of two things:
     - playing the engine line until captures stop (up to 8 plies) leaves the mover at least 2 points down; or
     - the move leaves a piece en prise. Static exchange evaluation (SEE) of that piece, net of anything the move captured, is ≥ 2, and the line does not win the material back.
6. **Great.** All of these must hold:
   - it is the engine's top move;
   - the loss is ≤ 0.02;
   - the position wasn't already decided;
   - the second line is at least 10 win% worse;
   - the move doesn't capture on the square the opponent just moved to.

   The research suggested a "crosses 50%" rule. It was left out on purpose: a best move cannot change the evaluation, so the rule only adds noise.
7. **Miss.** This replaces an Inaccuracy, Mistake or Blunder when all of these hold:
   - the opponent's previous move lost at least 0.10;
   - that move gave the mover an opportunity of 10 points or more (best win% now, minus the win% before the opponent's move);
   - the mover kept less than half of that gain;
   - the mover's own loss is more than 0.05;
   - the mover did not end up more than 5 points below where they were before the opponent's error.

**Phases** (`core/phase/divider.ts`, our own re-implementation in the spirit of the Lichess divider):
- **Middlegame** starts at the first position where there are 10 or fewer major and minor pieces, either back rank holds fewer than 4 of its own pieces, or the "mixedness" score is above 120. Mixedness scores 2×2 blocks for contact between the colours and for advancement.
- **Endgame** starts when there are 6 or fewer major and minor pieces.

## 7. Tactics (`core/tactics/motifs.ts`)

Every motif is derived from board geometry using chessops attack sets. When a motif claims material is won, that gain is **checked by playing the engine line until captures stop** (`chess/line.ts`).

| Motif | Rule |
|---|---|
| fork | The moved piece attacks two or more targets: the king, a piece worth more than it, or a piece that can be won by SEE. The line must win at least 2 points. |
| pin / skewer | Created by the moved slider. Pinned or skewered pawns are never reported. |
| discovered attack / check | Another slider's attack opens up through the square the moved piece vacated |
| double check | Two pieces give check |
| hanging | A capture that wins material by SEE. Recaptures are excluded. |
| mate, back-rank mate, mating attack | A mating attack means a forced mate in 5 or fewer, according to the engine. |
| promotion / underpromotion | |

`hangingAfter()` lists the mover's pieces that can now be won by SEE.

## 8. Explanations (`core/explain`)

- **`facts.ts`** builds `ExplainFacts` purely from the move, the engine lines, the classification and the motifs. It contains:
  - the evaluations as display strings;
  - the best move and best line in SAN;
  - the opponent's reply line in SAN;
  - the gap to the next-best move, for Great;
  - the motifs: played, missed and allowed;
  - material the opponent's best line wins. A specific piece is named only when the line's first move captures it and the net gain is at least that piece's value minus 1;
  - mate facts: mates in, allows mate in, missed mate in;
  - the sacrifice;
  - the Miss facts;
  - the tablebase categories;
  - the phase and the opening name.
- **`templates.ts`** turns each class into one to three plain sentences. It only inserts values taken from the facts. This text is the default and the fallback.
- **`validate.ts`** checks a candidate text against the facts:
  - the length and number of sentences, and that it contains no formatting characters;
  - that it mentions the move itself;
  - **moves and squares:** every SAN token and square name is in the facts' SAN set or square set;
  - **numbers:** every number appears in the facts' evaluations, percentages, gaps, mate counts or gains;
  - **pieces:** every piece word is one the facts mention;
  - **class words:** only this move's class word, plus "best", may appear. "Forced mate" is allowed;
  - **chess terms:** each of about 30 terms needs a fact that licenses it. Examples: fork, pin, mate, sacrifice, draw, file, rank, centre, development, initiative;
  - **tone:** no praise for an error, and no criticism of a good move.
- **The language-model path** (`src/main/llm`):
  - The provider interface is `LlmProvider.generateJson({system, user, model, credential})`. Both providers send `generateContent` with a JSON response schema `{text}` at temperature 0.2:
    - **`vertex`** (the default): Gemini on Vertex AI, authenticated with a service account like Metis.
      1. `vertexAuth.ts` signs an RS256 JWT-bearer assertion with Node `crypto`.
      2. It exchanges the assertion at `oauth2.googleapis.com/token` for an access token. The token is cached using wall-clock expiry and refreshed 5 minutes early.
      3. It calls `aiplatform.googleapis.com/v1/projects/{project}/locations/global/publishers/google/models/{model}:generateContent`.
      4. The default model is `gemini-4-hydrogen`.
    - **`gemini`**: the Gemini Developer API (`generativelanguage.googleapis.com`) with an API key.
  - **Credentials:**
    - Stored encrypted with `safeStorage`, one file per provider.
    - A service account can be imported from a file or pasted. If none is stored, the `VERTEX_AI_SERVICE_ACCOUNT` environment variable is used.
    - Settings reports only `hasKey`, the key's source and the project id.
  - **`rephrase()`** runs only when the feature is enabled *and* a credential exists. It validates the output in main, and the renderer validates it again before showing or caching it. Rejected wording is logged, and the template text is shown instead.
  - **Settings → Test** runs a sample through the same path.
  - **The prompt** says evaluations are from White's point of view and defines what each evaluation field means. The validator also requires evaluation numbers to keep their sign.
  - **Tests** check that every template passes the validator, that invented claims are rejected, and that the gating works. They cover JWT signing and verification, token caching and the Vertex URL, with mocked fetch. A live Vertex test is opt-in.
  - On 10 real explanations from the fixture game, `gemini-4-hydrogen` produced wording that the checker accepted every time.

## 9. Analysis board (`src/renderer/features/analysis`, a plugin route)

- **Move tree** (`core/analysis/tree.ts`):
  - Nodes have ids, and a path is the list of ids from the root.
  - Operations: add or reuse a move, add a line, delete, make a line the main line, move a variation up.
  - PGN import and export keep variations, comments, NAGs and `[%cal]`/`[%csl]` shapes.
  - `nullMoveFen` builds the position used for threat analysis.
- **State:** `store.ts` holds the tree, the current path, the source (scratch board, game or study chapter) and the orientation. A version counter drives re-renders and autosave. The view toggles are kept in `localStorage`.
- **Live engine** (`main/engine/live.ts`). This is separate from the deterministic review pool:
  - **Analysis:** one multi-threaded process runs `go infinite` with 1–5 lines. Updates are sent every 150 ms over `engine:live` and tagged with a request id. Starting a new position stops the previous search first; the requests are queued so two searches never overlap. An optional depth cap stops the search early.
  - **Practice:** a second process uses `UCI_LimitStrength` and `UCI_Elo` (1320–3190) to play against you.
  - **Threat mode:** a null-move position is evaluated through the cached review pool.
- **Explorer** (`main/net/explorer.ts`):
  - It uses `explorer.lichess.ovh`. `/masters` is public; `/lichess` needs a personal token, which is stored encrypted.
  - Results are cached, and requests are sent one at a time.
  - **Tablebase:** the probe now returns each move with its outcome for the side that plays it.
- **Studies:** a Dexie `studies` table (schema version 2). Each chapter is stored as PGN plus an orientation, saved 600 ms after each edit.
- **Board editor:** chessground in free mode, with piece palettes (drag or click), side to move, castling rights and a FEN field. It is validated with chessops before analysis, and impossible castling rights are removed.

## 10. Tactics trainer (`src/renderer/features/tactics`, a plugin route)

- **Puzzle set** (`resources/puzzles`, built by `scripts/build-puzzles.py` from the CC0 Lichess database):
  - It keeps puzzles that are reliably rated (RD ≤ 90), liked (popularity ≥ 50) and played at least 150 times.
  - Every theme first gets up to 2,000 of its best puzzles, so rare themes are present.
  - The rest is spread evenly over 100-point rating bands, best first (score = popularity × log(plays)).
  - The result is 500,000 puzzles across 73 themes, 30 MB gzipped.
- **Puzzle bank** (`main/tactics/bank.ts`):
  - It gunzips the set once (about 0.4 s) into a single buffer, with typed-array indexes: row offsets, ratings, and theme bitmasks of 4×32 bits.
  - A query scans all 500k rows for the rating range and *any* of the chosen themes, reservoir-samples candidates, and skips recently attempted ids.
  - Rows are parsed only when served.
- **Core logic** (`core/trainer`):
  - **Rating:** Glicko-2, implemented from Glickman's paper and tested against his worked example. Each attempt counts as one rating period.
  - **Judging:** `judgeMove` accepts the solution move or any checkmate. For puzzles from your own games, it also accepts moves within 2 win% of the best.
  - **Stats:** `computeStats` gives overall and per-theme success, average solved rating, Elo-style performance and time, plus streaks. Strengths and weaknesses are themes with at least 6 attempts whose performance sits above or below your overall performance.
  - **Review schedule:** `nextReview` brings a miss back after 1, 3, 7, 14 and 30 days.
- **Levels:** chess.com rating bands converted with Lichess ≈ 0.8082·chess.com + 592 (a published rapid-rating regression), and always labelled "≈".
- **Puzzles from your own games:** for each of your reviewed Mistake, Blunder or Miss moves where the best move was at least 10 win% better than the second best, the opponent's previous move plays first, then you must find the best move. The puzzle is tagged with themes from the motifs you missed, and it is unrated.
- **Storage:** Dexie schema version 3 adds `puzzleAttempts` (the first outcome of each puzzle, with the puzzle itself, so misses can be replayed) and `puzzleReview`. The rating is kept in `meta['tactics.rating']`.

## 11. Extension points for later features (M5 and M6)

A **feature plugin** (`src/renderer/plugins/registry.ts`) can contribute:
- `passes`: analysis passes, which are merged into the shared pass registry;
- `reviewTabs`: tabs under the eval graph. Each tab receives `ReviewData` and the cursor;
- `routes`: top-level screens, which also appear in the navigation.

You register a plugin in `src/renderer/plugins/index.ts`.

**M5, the insights dashboard.** Add a plugin with an `insights` route that queries `db.gameSummary`. That table is indexed on `playedAt`, `myColor` and `timeClass`, and already holds:
- accuracy, overall and by phase;
- class counts;
- the ECO code, the opening, and the ply where the game left the book;
- errors by phase;
- the motifs missed and allowed, by kind;
- errors in time trouble, and fast errors.

New metrics become new fields in the `summary` pass: bump its `version`, and stale rows are recomputed.

**M6, the tactics trainer:** built. See §10.

**Other extensions:**
- **New engine:** implement the `evaluate` method of `PassServices` (see `engine/nativeProvider.ts`), for example with Stockfish compiled to WASM.
- **New game source:** add an importer next to `features/library/importer.ts` that calls `buildGame()` with a new `GameSource`.

## 12. Design system

The direction is called *Study*: a printed chess book read at night. The chrome stays quiet, and colour is reserved for the board, the eval graph and the move-class glyphs.

**Tokens** (`design/tokens.css`):
- **Neutral ramp:** `#15161A` background, `#1D1F24` surface, `#E7E5DF` text with two quieter tones. Hairlines are the text colour at 8% and 14%.
- **Accent:** one oxblood, `#C2564F`. It marks the selection, the current-move cursor, active tabs and the best-move arrow.
- **Paper theme:** the same structure on `#F4F1EA`, with the accent `#8C2F2B`.
- **Type:** Newsreader for display text, IBM Plex Sans for the interface, and IBM Plex Mono with tabular figures for moves and numbers. All three are bundled with `@fontsource`.
- **Spacing:** a 4 px grid.
- **Corner radii:** 2, 4 and 6 px.
- **Motion:** one easing curve, `cubic-bezier(0.22,1,0.36,1)`, used for 140, 200 and 360 ms transitions.

**Rules:**
- no gradients, glows, emoji or shadows except on sheets;
- sentence case everywhere;
- tables and lists use hairline rows, not cards.

**Glyphs** (`design/glyphs/glyphs.ts`): one SVG per class, each a coloured disc with a mark of the same stroke weight, so every class has both a colour and a shape.
- The scoresheet shows them in a narrow **margin** column. That is the app's signature detail.
- The eval graph shows them as dots.
- The board shows them through chessground's `customSvg`.
