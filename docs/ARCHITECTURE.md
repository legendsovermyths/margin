# Margin architecture

This document describes how Margin is built today: the process model, the IPC contract, the data model, the analysis pipeline, the classification rules, the explanation layer, the design system, and the extension points for future features.

## 1. Process model

| Process | Code | Responsibilities |
|---|---|---|
| **Main** (Node) | `apps/desktop/src/main` | Runs the Stockfish pool (`engine/`), calls the chess.com, tablebase and opening-explorer clients from `packages/core/net`, and runs the language-model providers (`llm/`). Holds settings and secrets (`settings/`), owns window security, and serves the native dialogs. |
| **Preload** | `apps/desktop/src/preload` | Exposes `window.margin` (type `MarginApi`) through `contextBridge`. It imports only the channel constants, so it stays valid under `sandbox: true`. |
| **Renderer** (React) | `apps/desktop/src/renderer` | The UI, the Dexie database, and the analysis manager. The analysis manager runs the pipeline. |
| **Core** (pure TypeScript) | `packages/core` (`@margin/core`) | Chess logic, maths, classification, tactics, explanations, export and the pipeline. Also the UCI session over a `UciTransport` (the desktop spawns a process; the phone runs Stockfish in-process), the analysis job runner, the live engines and the web clients. It imports nothing from Electron, the DOM or React Native, so it is unit-tested under Node and shared by every app. |
| **App logic** (TypeScript) | `packages/app` (`@margin/app`) | What both apps share above the core: the stored row shapes, the sync engine and its `SyncStore` contract, sign-in and scheduling (`createSync`), the phone's SQLite store (`SqlStore`), and the SQLite puzzle bank. No DOM or React Native APIs. |
| **iPhone app** | `apps/mobile` | Expo / React Native. Stockfish runs in-process (`modules/margin-stockfish`), the board is drawn with Skia, data is in SQLite. In progress. |

The BrowserWindow is locked down:
- `contextIsolation`, `sandbox` and no `nodeIntegration`;
- navigation and new windows are blocked;
- all permission requests are denied.

The renderer's CSP is `default-src 'self'`. All network traffic goes through the main process, which sends a `User-Agent`, applies timeouts and backs off on 429 and 5xx responses.

## 2. IPC contract (`apps/desktop/src/shared/ipc.ts`, `apps/desktop/src/shared/channels.ts`)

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
| `settings.get/set/setApiKey` | | `Settings`. The key itself is never returned, only `hasKey`. |
| `app.info/openExternal/saveFile` | | `openExternal` only opens allow-listed https hosts. |

## 3. Engine

`EngineService` keeps a pool of `UciProcess` workers. The pool size comes from the **Parallel searches** setting, and the default is one less than the number of cores. Each worker is configured with:

```
Threads 1, Hash 32, MultiPV 3, UCI_ShowWDL true      (REVIEW_ENGINE_OPTIONS in packages/core/engine/jobs.ts)
```

For every position, a worker runs this sequence:

```
ucinewgame → isready → position fen … → go nodes N
```

That gives a single-threaded search from a clean hash with a fixed node budget, so **results are deterministic**. Multi-threaded search was dropped because, at the same node budget, it gave different classifications on different runs. The hash size is fixed as well: at the same node budget, 16, 23 and 64 MB gave different evaluations and sometimes a different best move. With every option fixed, a game gets the same grades on any Mac and on the phone. The **Hash memory** setting only sizes the analysis board's engine.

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

## 4. Data model (Dexie, `apps/desktop/src/renderer/db/schema.ts`)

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

## 5. Analysis pipeline (`packages/core/pipeline`)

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
| `threatcheck` | engine, classify | For mistakes and blunders that less than two points of material don't explain: the position after the engine's reply with the turn handed back, and the engine's search of it. Whatever the opponent would do with that free move is their threat. Skipped when the player is in check. About 7–11% more review time on the 12 fixture games. |
| `explain` | engine, classify, tactics, phase, opening, tablebase, ideas, threatcheck | `facts[]`; the words are composed where they're shown |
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
3. **Checkmate:** delivering mate on the board is always Best. A mated position scores 100% (the `MATED_CP` sentinel is treated as decided, not clamped to ±10 pawns).
4. **Base class** from `loss`:

   | Loss | Class |
   |---|---|
   | ≤ 0.001 | Best |
   | ≤ 0.02 | Excellent |
   | ≤ 0.05 | Good |
   | ≤ 0.10 | Inaccuracy |
   | ≤ 0.20 | Mistake |
   | more | Blunder |

   - The engine's top move is always **Best**.
   - **Rating-aware grading** (Settings → Analysis → Grading, on by default): the class is taken from `gradeLoss`, the same loss measured on the mover's `curveForRating(rating)` from the game's Elo headers. From 2000 up that is the Lichess curve. Below, the slope falls linearly to half at 600 and under, and the clamp rises from ±10 to ±15 pawns. Near equality this grades weaker players' small slips more gently; far from equality big swings still register, because a 500-rated player who is a piece down is not lost. `loss` (used for accuracy, key moments and the Brilliant, Great and Miss gates) always stays on the Lichess curve. "Strict" grades everyone on the Lichess curve.
5. **Mate rules.** Mate counts are the mating side's moves, so the fastest continuation of a mate in N leaves a mate in N−1.
   - Not playing a mate in **1 or 2** is a **Miss**, whether a slower mate remains or the mate is lost while still at 50% or better. If the move leaves the mover below 50%, it keeps its Mistake or Blunder grade.
   - Losing a mate in **3** while still at 90% or better is a Miss.
   - A slower mate from a mate in 3 or more is Excellent, not Best.
   - Losing a longer mate is graded by win% alone (a mate in 7 is not a fair "miss").
   - Walking into a forced mate (when the mover wasn't already being mated) is graded by how good the position was, not by win% alone: from −7 or better it is a Blunder, from −10 to −7 at least a Mistake, otherwise at least an Inaccuracy. `ALLOWS_MATE` is recorded.
6. **Giving away material** (`classify/material.ts`). Win% barely moves once a game is far from equal, so a piece left to be taken in a "lost" position would otherwise read as Excellent. `materialSwing` settles the move played plus the engine's reply line, and the engine's best line, from the position before the move. A trade counts as nothing.
   - If the move gives away at least 2 points more than the best line and the evaluation drops by at least 2 pawns, it is at least a **Mistake**. At least 5 points (a rook or the queen) with a drop of 3 pawns or more makes it a **Blunder**.
   - If the mover is still at 97% or better afterwards, it is at most an Inaccuracy.
   - `LOSES_MATERIAL` is recorded. Mates are left to the mate rules.
   - When the best line gives up about as much (within 2 points), the explanation says the material "was going to be lost either way" (`lostEitherWay`). The validators only allow that wording, or anything like it, when that fact is set.
7. **Brilliant.** All of these must hold:
   - the loss is ≤ 0.02;
   - the move isn't a promotion;
   - the best line was under 90% (about +6) and over 3%: nothing is brilliant once the game is already won;
   - after the move, the mover is at 50% or better;
   - the move is a **real sacrifice** (`classify/sacrifice.ts`). That means one of two things:
     - playing the engine line until captures stop (up to 8 plies) leaves the mover at least 2 points down **and that includes a piece** (minor, rook or queen: giving up pawns is a gambit, not a sacrifice); or
     - the move leaves a piece en prise. Static exchange evaluation (SEE) of that piece, net of anything the move captured, is ≥ 2, and the line does not win the material back.
8. **Great.** All of these must hold:
   - it is the engine's top move;
   - the loss is ≤ 0.02;
   - the position wasn't already decided;
   - the second line is at least 10 win% worse;
   - the move doesn't capture on the square the opponent just moved to.

   The research suggested a "crosses 50%" rule. It was left out on purpose: a best move cannot change the evaluation, so the rule only adds noise.
9. **Miss.** This replaces an Inaccuracy or Mistake, or a Blunder that still leaves the mover at 50% or better, when all of these hold:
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
| hanging | A capture that wins material by SEE. Recaptures are excluded only when they complete a roughly even trade (the piece taken back is worth at most one point more than what the opponent just captured), so winning a queen that grabbed a pawn still counts. |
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
  - the phase and the opening name;
  - for errors, the **reasons** from `reasons.ts` (below).
- **`reasons.ts`** works out why an error was an error, from the board and the engine lines only. Lines are compared over 8 plies from the position before the move (`lineMaterial`: further while captures continue, and a capture left hanging at the end is settled by a static exchange), so "pin the queen, then take it" counts the queen. Each reason is present only when true:
  - **ignored threat:** a piece of the mover's was already losing a static exchange before the move. The move doesn't save it, the reply takes it, and the best line keeps it. When the opponent's previous move created the attack, that move is named;
  - **loose piece:** the move put a piece where it can be taken, took a defender away, or otherwise left it to be taken. Same checks, from one pawn up;
  - **opened line:** the move vacated a square on the line the reply uses to pin a piece worth two points more than the pinner to the king, or to give check;
  - **threat** (from `threatcheck`): a forced mate, or a material win of two points or more beyond what the real line wins. A capture or check that scores within half a pawn of the engine's top line is named instead of an in-between move;
  - **king cover:** a pawn pushed in front of a castled king, after which the reply lands next to the king or checks it within two moves;
  - **missed win:** the best line ends with more material. A piece is named only if it is captured and kept (not a recapture, not taken back), or taken back for much less ("the queen for the knight"); a piece taken later in the line reads "leads to winning";
  - **line loss:** the reply line quoted up to the point where its material gain is settled, and only for the gain that quote shows;
  - **what the better move does:** protects the piece, moves it to safety, or covers the reply's square (only if the reply could still be played and would still capture the same thing);
  - **plan:** both lines come out level in material, so the mover's moves in the best line are the engine's plan.
- **`bubble.ts`** writes the one explanation each move gets: a headline that gives the verdict once ("Nf3 is a blunder"), the evaluation, and one to three sentences that say what happens and what was better, including the better move's tactic, mate lengths and tablebase results. **An error is never explained by the evaluation:** the first reason that applies leads (mate, a missed win worth more than the loss, an ignored threat, an opened line, a loose piece, a tactic, a lost piece, a threat, a line that wins material, a king weakness), followed by "Better was X, which …". With no concrete reason it says so: "This one is positional" (inaccuracies) or "The damage is longer-term" (mistakes and blunders), with the engine's plan. An error never praises the move's idea, and sentences carry no evaluation numbers: those sit next to the headline and in the graph. It only inserts values taken from the facts, and it is written for "you", "your opponent" or the side's name. `explainText` gives the same words as one line for PGN comments and the coach's input. `phrases.ts` holds the motif phrasing ("forks the king and the rook"). Nothing stores the words: they are composed from the stored facts where they are shown, so a wording change reaches every reviewed game.
- **`validate.ts`** checks a candidate text against the facts:
  - the length and number of sentences, and that it contains no formatting characters;
  - that it mentions the move itself;
  - **moves and squares:** every SAN token and square name is in the facts' SAN set or square set;
  - **numbers:** every number appears in the facts' evaluations, percentages, gaps, mate counts or gains;
  - **pieces:** every piece word is one the facts mention;
  - **class words:** only this move's class word, plus "best", may appear. "Forced mate" is allowed;
  - **chess terms:** each of about 30 terms needs a fact that licenses it. Examples: fork, pin, mate, sacrifice, draw, file, rank, centre, development, initiative;
  - **reasons:** wording about a threat, a loose or undefended piece, the king's cover, an opened line, a positional move or "nothing is won or lost" needs the matching reason in the facts, and every move it quotes must be in that reason's line;
  - **an error needs a reason:** text whose only content is the evaluation and a bare "Better was X" is rejected;
  - **tone:** no praise for an error, and no criticism of a good move.
- **The language-model path** (`apps/desktop/src/main/llm`):
  - The provider interface is `LlmProvider.generateJson({system, user, model, credential})`. Both providers send `generateContent` with a JSON response schema `{text}` at temperature 0.2:
    - **`vertex`** (the default): Gemini on Vertex AI, authenticated with a service account.
      1. `vertexAuth.ts` signs an RS256 JWT-bearer assertion with Node `crypto`.
      2. It exchanges the assertion at `oauth2.googleapis.com/token` for an access token. The token is cached using wall-clock expiry and refreshed 5 minutes early.
      3. It calls `aiplatform.googleapis.com/v1/projects/{project}/locations/global/publishers/google/models/{model}:generateContent`.
      4. The default model is `gemini-4-hydrogen`.
    - **`gemini`**: the Gemini Developer API (`generativelanguage.googleapis.com`) with an API key.
  - **Credentials:**
    - Stored encrypted with `safeStorage`, one file per provider.
    - A service account can be imported from a file or pasted. If none is stored, the `VERTEX_AI_SERVICE_ACCOUNT` environment variable is used.
    - Settings reports only `hasKey`, the key's source and the project id.
  - Gemini rewords a move's explanation only through the coach (below); there is no second, separately reworded text.
  - **Settings → Test** runs `rephrase()` on a sample explanation to check the credential and model, validating the output against the sample's facts.
  - **The prompt** says evaluations are from White's point of view and defines what each evaluation field means. The validator also requires evaluation numbers to keep their sign.
  - **Tests** check that every explanation passes the validator from every point of view, that it keeps every fact the retired second generator stated, that invented claims are rejected, and that the gating works. They cover JWT signing and verification, token caching and the Vertex URL, with mocked fetch. A live Vertex test is opt-in.
  - On 10 real explanations from the fixture game, `gemini-4-hydrogen` produced wording that the checker accepted every time.

### The coach (`core/coach`, `main/llm/coach.ts`, `renderer/features/coach`)

When a model is configured and a persona is chosen (Settings → Explanations → Coach: warm coach, dry wit, strict trainer or commentator), each reviewed game gets a short **story** at the top of the Report and a **comment on each key moment** (move panel and Moments tab). It runs in the background after analysis and when an older game is opened, and is cached in the Dexie `coach` table (schema version 5) under a hash of the fact sheet, persona and model.

- **Fact sheet** (`buildCoachFacts`): players, result and termination, opening and the move that left book, accuracy, final phase and evaluation, and each key moment with its label (`14...Rf8`), class, evaluations, verified explanation (`explainText`) and full `ExplainFacts`.
- **Principles** (`principles.ts`): a fixed, vetted list (develop pieces, early queen, castle early, blunder check, opponent threats, look for mate, punish errors, time management, trade when ahead). Each has a deterministic trigger over the game (for example, king still on its home square after move 12 with queens on and errors after it). Only triggered principles are offered to the model, tied to a side and the plies they concern, and only they license their vocabulary (development, king safety, centre…).
- **Arc** (`buildArc`): who was clearly better on average in each phase (White's win% above 60 or below 40), how many times a clear advantage (65%) passed between the sides, whether the winner was ever at 20% or below (a comeback), and who got into time trouble.
- **Output** is structured JSON: story sentences each with a `ref` (`opening`, `arc`, `moment:<ply>`, `result`, or `aside` for up to two lines of pure colour with no chess content), and comments of up to four sentences by ply with an optional principle id. The prompt asks for a story with tension and turning points and a coach's voice, while every chess claim stays tied to the facts.
- **Validation** (`validate.ts`, run in main and again in the renderer) checks each story sentence against its ref alone, and each comment against its move's facts, with all the move-explanation rules plus:
  - numbered moves must have the right number and side;
  - "X is winning/better/losing" must agree with an evaluation of that fact (≥ 0.7 either way);
  - results ("won", "drew") and endings (checkmate, resignation, time…) must match the game;
  - phase words must match the fact's phase;
  - a class word with side names must name the mover;
  - counts written as words ("mate in three", "two pawns") are checked like digits;
  - "you" is only allowed when the user's side is known, and "you played…" or "your Blunder" only for the user's own move (and "your opponent…" only for theirs);
  - drama needs the arc: a seesaw or lead changes need at least two lead changes, a comeback needs one, and the clock or time trouble needs someone in time trouble;
  - idea wording about a moment (blocks, trades, retreats, develops…) needs that move's detected idea;
  - no exclamation marks.

  Rejected sentences and comments are dropped one by one. The model's story is used when at least three sentences survive; if its ending was dropped, the ending from the facts is added. Otherwise a template story (opening, arc, the three biggest moments, the ending) is shown.
- **Known limit:** a winning/losing claim is checked against the fact's evaluations before *and* after the move, so "before" vs "after" wording is not distinguished.

### Everyday ideas and the coach bubble (`core/ideas`, `core/explain/bubble.ts`)

Each move in Review gets a bubble: a headline ("Bd6 is good"), the evaluation and a short sentence.

- **Ideas** (`detectIdeas`, the `ideas` pass) are board-only facts about a move: development (a knight or bishop leaving its home square in the opening), castling, a first d/e-pawn push to the centre, a piece placed in front of its own unmoved d/e-pawn, an early queen (before move 7 with two minors at home), the same piece moved twice in the opening for no tactical reason, a king walk that gives up castling, attacking a piece it can win or one worth more, protecting a piece that could be won, moving a piece out of danger, an even trade the engine expects to be taken back, passed pawns, and the king walking to the centre in a queenless endgame. An idea says what happened, never whether it was wise; that stays with the engine's class.
- **Composer** (`composeBubble`): for good moves the sentence comes from the first that applies: mate, a sacrifice, a tactic the move plays, the main good idea plus one drawback ("…, but it blocks your d-pawn"), or a line for the class. Errors take the reasons path described in §8 and add the better move. Wording is for "you", "your opponent" or the side's name, in the chosen voice, picked by ply so a game always reads the same. The last book move names the opening.
- **Checks**: `IDEA_CLAIMS` recognises wording that claims an idea ("into the game", "blocks", "twice", "to safety"…) and rejects it unless the idea was detected, in every explanation. `validateBubble` adds that "you" is only used on the user's moves and "your opponent" only on theirs, and that phase words match the move's phase. Praise words (including wisely, sensibly, clever) are rejected on errors. Tests cover every idea × voice × perspective, and every bubble on the regression games.
- **Rewording**: with a model configured, `coachBubbles` sends every move's facts and sentence in one request after the story; each rewrite is validated against its own facts in main and again in the renderer, and stored in the `coach` row. Key moments keep the coach's own comment.
- **Show idea** (`features/review/ideaShapes.ts`) draws the same facts: the mate line, the lost piece and its captor, the missed move, the tactic's arrows, or the idea's arrow or ring.

### Trying lines in Review (`core/analysis/variation.ts`)

The Review board is always playable. `playMove` turns a move into either a step along the game (it is the game's next move) or a single-line `Variation` branching from the current ply; replaying the next move steps forward, a different one replaces the rest. Variations live only in component state. While one is shown, the coach bubble is replaced by an engine-only panel fed by the live Stockfish process (`useLiveEngine`, separate from the review pool, capped at depth 30): eval bar, best arrow and best line. The one sentence about the move compares the evaluation before and after and names the top move, and is only shown when both sides come from the review or from a live search of depth 14 or more; explored moves are never graded or explained by the coach. `a` passes the game, the branch ply and the line to the analysis board (`?game=&ply=&line=&at=`), which adds it as a variation; its **Back to review** returns to the game at the last main-line ply (`/game/:id?ply=`).

## 9. Analysis board (`apps/desktop/src/renderer/features/analysis`, a plugin route)

- **Move tree** (`core/analysis/tree.ts`):
  - Nodes have ids, and a path is the list of ids from the root.
  - Operations: add or reuse a move, add a line, delete, make a line the main line, move a variation up.
  - PGN import and export keep variations, comments, NAGs, `[%cal]`/`[%csl]` shapes and `[%eval]`. A bookmark is NAG 220 ("diagram"), so it needs no field of its own and older versions carry it along.
  - `nullMoveFen` builds the position used for threat analysis.
- **State:** `store.ts` holds the tree, the current path, the source (scratch board, game or study chapter) and the orientation. A version counter drives re-renders and autosave. The view toggles are kept in `localStorage`.
- **Live engine** (`main/engine/live.ts`). This is separate from the deterministic review pool:
  - **Analysis:** one multi-threaded process runs `go infinite` with 1–5 lines. Updates are sent every 150 ms over `engine:live` and tagged with a request id. Starting a new position stops the previous search first; the requests are queued so two searches never overlap. An optional depth cap stops the search early.
  - **Practice:** a second process uses `UCI_LimitStrength` and `UCI_Elo` (1320–3190) to play against you.
  - **Threat mode:** a null-move position is evaluated through the cached review pool.
- **Undo:** the board store never edits a tree in place. Each change copies the nodes on its path (`forkPath`) and records the previous board in `core/analysis/history.ts`, so old versions share everything else. Loading another board is a step too.
- **Previews:** a line being looked at lives in `usePreview`, outside the tree, and the live engine stays on the tree's position. It clears when the tree or the current move changes.
- **Understand:** `core/explain/explainMove.ts` explains any legal move in any position with the review's own rules (classification, motifs, ideas, reasons, threat check), without needing a game. It also names the opponent's threat a sound move answers, when none of the engine's best replies still carries it out. Positions are evaluated in the cached review pool at the review's settings, up to 1M nodes; the live engine is off meanwhile.
- **Compare:** `core/explain/compare.ts` ranks up to three explained moves and says how the ends of their lines differ (material, a tactic, pawn structure), leaving out what they share. Moves within 2 win% are about equal. `useComparison` (`packages/app/analysis/explain.ts`) asks for `exact` evaluations: a cached search with a bigger budget is not accepted, so every move is judged at the same nodes and MultiPV. The set lives in `useCompare`, outside the tree.
- **My games:** `core/openings/myGames.ts` counts the library's moves from a position, by `fenKeyBefore`, so transpositions are found. It reads the library through `MyGamesSource`: the desktop uses the `[fenKeyBefore+uci]` index (Dexie version 8), the phone an expression index over the JSON (`plies_position`). Each looks only at index keys, and keeps a short record of every game in memory until one changes.
- **Practise:** `core/trainer/studyPractice.ts` turns a chapter into positions and results into a schedule (the puzzles' 1, 3, 7, 14, 30 days). `packages/app/analysis/practise.ts` runs a session with its own position, so the tree isn't touched; any change to the board ends it. Only the first result for a position counts, and getting it right early changes nothing. The schedule is its own table (`studyReview`, Dexie version 9; `study_review` on the phone) and not part of the study: studies sync whole, so progress on one device could undo edits made on another. A position is found again by study, chapter and `fenKey`; one edited out of its chapter is let go.
- **Looking closer:** `core/analysis/inspect.ts` finds a piece's attackers and defenders and runs `see` without those that may not capture; it also finds loose pieces, pins and weak pawns. `packages/app/analysis/tools.ts` holds the picked piece, folded variations (by node id, in memory) and `useLineGraph`, which evaluates the current line in the review pool at the Fast budget, four positions at a time so an explanation can get in between. Those evaluations go into a PGN only on Export: writing them to a study would make looking at it an edit, and studies sync whole. `viewOptions.ts` lists every switch once for both apps; new ones are new fields of `analysis.view`.
- **Shared with the phone:** the board's state (`packages/app/analysis/board.ts`), what is shown (`shown.ts`), explaining and comparing (`explain.ts`) and keeping work (`persist.ts`) are the same code in both apps; each supplies its engine and storage.
- **Keeping work** (`persist.ts`): a study chapter is saved on every edit, whichever screen is open. Any other board is kept in local storage and restored at start.
- **Explorer** (`main/net/explorer.ts`):
  - It uses `explorer.lichess.ovh`. `/masters` is public; `/lichess` needs a personal token, which is stored encrypted.
  - Results are cached, and requests are sent one at a time.
  - **Tablebase:** the probe now returns each move with its outcome for the side that plays it.
- **Studies:** a Dexie `studies` table (schema version 2). Each chapter is stored as PGN plus an orientation, saved on every edit.
- **Board editor:** chessground in free mode, with piece palettes (drag or click), side to move, castling rights and a FEN field. It is validated with chessops before analysis, and impossible castling rights are removed.

## 10. Tactics trainer (`core/trainer`, `app/trainer`, and a screen in each app)

- **Puzzle set** (`apps/desktop/resources/puzzles`, from the CC0 Lichess puzzle database, built in three steps):
  1. `apps/desktop/scripts/build-puzzles.py select` keeps only well-established puzzles: rating deviation ≤ 80 (the rating is reliable), popularity ≥ 80 (players liked it) and at least 300 plays. Every theme first gets up to 3,000 of its best puzzles, so rare themes are present; the rest is spread evenly over 100-point rating bands, best first (score = popularity × log(plays)). Candidates are written in a stable hashed order, so any prefix is a balanced sample.
  2. `apps/desktop/scripts/verify-puzzles.py` re-checks **every solver move** with Stockfish 19 (MultiPV 2, single thread, fresh hash per puzzle). The puzzle move must be the engine's top move, and the runner-up must be at least 15 win% worse, or not mate when the solution mates, or mate strictly slower. Equal-length mates are only tolerated on the final move (the trainer accepts any mate there), and on the final move a different top move is fine if the puzzle move also mates in one. A fast pass runs at 40k nodes; anything it rejects is re-checked at 400k nodes, and the deeper verdict is final, so search noise never removes a good puzzle.
  3. `apps/desktop/scripts/build-puzzles.py pack` writes the verified puzzles to `apps/desktop/resources/puzzles/puzzles.tsv.gz`.
  - The result: all 1,100,000 candidates were checked; 1,098,543 passed (1,140 had a runner-up within 15 win%, 317 had a different best move) and all of them ship: 73 themes, 65 MB gzipped. The bank loads them in under a second.
  - A second source (puzzles mined from master over-the-board games in the Lichess broadcast database) was considered and left out for now: those puzzles would have no rating, so levels could not use them, and they lack the play-count and popularity vetting the Lichess set has.
- **Puzzle bank** (`main/tactics/bank.ts`):
  - It gunzips the set once (about 0.4 s) into a single buffer, with typed-array indexes: row offsets, ratings, and theme bitmasks of 4×32 bits.
  - A query scans all rows for the rating range and *any* of the chosen themes, reservoir-samples candidates, and skips recently attempted ids.
  - Rows are parsed only when served.
- **Core logic** (`core/trainer`):
  - **Rating:** Glicko-2, implemented from Glickman's paper and tested against his worked example. Each attempt counts as one rating period.
  - **Playing a puzzle:** `PuzzleSession` (`app/trainer/session.ts`) holds the whole flow for both apps: the opponent's move, judging, the answer to a wrong move, stepped hints, the solution, and recording the first outcome once. Each app gives it a store, an engine and its sounds or haptics.
  - **Why a move fails** (`core/trainer/refute.ts`): the engine's reply to a wrong move (fast preset), described by the first that applies: a mate, a slower mate, still winning, material counted once captures settle with the tactic behind it, or the evaluation. The board waits at most 1.2 s for the engine before taking the move back; a later answer is still shown as text.
  - **Judging:** `judgeMove` accepts the solution move or any checkmate. For puzzles from your own games, it also accepts moves within 2 win% of the best on the first move; such an alternative ends the puzzle, since the stored line no longer applies.
  - **Why it works** (`core/trainer/whyItWorks.ts`, shown after every puzzle): template sentences from verified facts only. The tactic behind each solver move comes from `tagMove` checked along the line; checkmate is read off the board; material is the **net** trade (like pieces cancel) from the position shown to the point where captures stop, continuing with the engine's best defence after the last move, and is left out if the last capture could still be answered; the comparison is the engine's second line at the first move (MultiPV 2, fast preset), with evaluations from the solver's side.
  - **Stats:** only first tries at puzzles from the set count (`measured`): repeats and own-game puzzles, which have a placeholder rating, would skew them. `computeStats` gives overall and per-theme success, average solved rating, Elo-style performance and time, plus streaks. A theme's performance is compared with your overall once it has 6 attempts.
  - **Review schedule:** `nextReview` brings a miss back after 1, 3, 7, 14 and 30 days.
- **Levels:** chess.com rating bands converted to puzzle ratings with a table of medians from a published comparison of about 2,800 players (`PUZZLE_BY_CHESSCOM`), always labelled "≈". Puzzle ratings run several hundred points above game ratings, so a game-rating formula doesn't fit. Levels and "Match my rating" sit about 150 points under the player's, where about 70% are solved.
- **Today's training** (`core/trainer/daily.ts`, `level.ts`, `focus.ts`; run by `app/trainer/daily.ts`):
  - **Nothing about a session is stored.** Each attempt carries a `daily` tag (day, slot, focus), and progress, time, the recap and the week are worked out from those. So a session can be resumed, on another device too, and sync needs no new table.
  - **Slots:** warm-up, your own game, focus, your move, defence, review, and an optional harder one at the end, each with a target success rate and a typical time (`SLOTS`).
  - **Length:** `nextSlot` picks each puzzle by the time left, using your own pace from past clean solves, rather than from a fixed list, which would finish far too early or late for some players. `daily.test.ts` simulates sessions at several speeds and fails if they drift out of 15–20 minutes or away from about 75% clean. The typical times are estimates.
  - **Difficulty:** `trainingLevel` blends the puzzle rating with the one your recent game rating suggests, weighted by how certain each is, so games place a new player and puzzles take over. It only chooses puzzles; the stored rating is untouched.
  - **Focus:** `weeklyFocus` scores each theme by how often you missed or allowed it in recent games and how you do on it in puzzles. It is settled once the week's training begins. Every third focus puzzle is something else, so it still has to be recognised.
  - **New games** (`app/trainer/newGames.ts`): opening Tactics imports this month's games, at most every half hour, and queues the newest three for review.
- **Practice modes** (`app/trainer/practice.ts`): each is the same `PuzzleSession` with another source of puzzles. `PuzzleSource` (`app/trainer/source.ts`) finds them for Today and Practice alike.
  - **Your move:** about six in ten are tactics from the set, the rest quiet positions from your games (`quietFromGame`: level, no material to win, the best move neither a capture nor a check, and three moves within 3 win%). In a quiet position the engine grades your move, and anything up to a Good is right (`isSound`).
  - **Defence:** `defensiveMove` puzzles, and your mistakes turned round (`allowedFromGame`): your move is played and you find the one clear answer to it.
  - **Rush** (`core/trainer/rush.ts`, `app/trainer/rush.ts`) starts 500 points under your level and climbs 40 with each solve.
  - **Repeated sets** (`core/trainer/sets.ts`): a set is the puzzles of its first round.
  - **Nothing new is stored.** Attempts carry a `mode`, `rush` or `set` tag, and scores, bests, rounds and what comes next are read from them, so they sync without a new table. Tagged attempts are left out of the rating and the theme figures.
- **Blind spots** (`blindSpots` in `core/trainer/focus.ts`) sets each tactic's puzzle results beside `missedMotifs` and `allowedMotifs` from the game summaries. The weekly focus is the costliest of them. Games are checked for twelve motifs only, so tactics such as deflection show puzzle results alone.
- **Puzzles from your own games:** for each of your reviewed Mistake, Blunder or Miss moves where the best move was at least 10 win% better than the second best, the opponent's previous move plays first, then you must find the best move. The puzzle is tagged with themes from the motifs you missed, and it is unrated. The daily session takes recent, costly ones first (`rankOwnPuzzles`).
  - When one is picked, `extendPuzzleLine` (`core/trainer/extend.ts`) lengthens it Lichess-style: the opponent answers with the engine's best reply, and the next solver move is added only while it is the unique clear answer (`uniqueBest`: at least 15 win% better than the runner-up, or mate when the runner-up is not, or a strictly faster mate). It stops at game end, at the first ambiguous step, or after three extra moves. Lines are cached per puzzle and engine in `ownPuzzleLines`.
- **Storage:** Dexie schema version 3 adds `puzzleAttempts` (the first outcome of each puzzle, with the puzzle itself, so misses can be replayed, the first wrong move, and its daily tag) and `puzzleReview`; version 4 adds `ownPuzzleLines`. The rating is kept in `meta['tactics.rating']`.

## 10b. Cloud sync (`core/sync`, `renderer/sync`, `supabase/`)

Optional and off unless the build has a Supabase URL. The local database stays the source of truth. Dexie hooks queue changes in an `outbox`, and `SyncEngine` pulls and then pushes them as rows of one generic shape. Conflicts resolve last-write-wins per record; attempts are an append-only union, and the puzzle rating is replayed from them. Reviews travel as a compressed bundle of pass outputs with trimmed evaluations. Formats and rules: [SYNC.md](SYNC.md).

## 11. Extension points for later features (M5 and M6)

A **feature plugin** (`apps/desktop/src/renderer/plugins/registry.ts`) can contribute:
- `passes`: analysis passes, which are merged into the shared pass registry;
- `reviewTabs`: tabs under the eval graph. Each tab receives `ReviewData` and the cursor;
- `routes`: top-level screens, which also appear in the navigation.

You register a plugin in `apps/desktop/src/renderer/plugins/index.ts`.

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
