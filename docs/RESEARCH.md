# Personal chess game analyser: research and plan

*Research date: Dec 2026. Items marked ✅ were checked directly against the live API or source code. Everything else comes from the research reports and should be confirmed during the build.*

---

## 1. Verdict

We can build this, and nothing in it is especially risky. Every hard part has an open, documented reference implementation:

| Problem | Solved by | Status |
|---|---|---|
| Engine | Stockfish 17 compiled to WebAssembly (`nmrugg/stockfish.js`, GPL-3.0) | Actively maintained ✅ |
| Fetching my games | chess.com Published-Data API. No auth needed, `Access-Control-Allow-Origin: *`, ETag support | ✅ verified |
| Win% and accuracy maths | Lichess `WinPercent.scala` and `AccuracyPercent.scala` | Formulas verified |
| Move classes (Best → Blunder) | chess.com publishes the expected-points thresholds. Chesskit implements Brilliant and Great | Verified |
| Opening names and Book moves | `lichess-org/chess-openings`, CC0 | Free to use |
| Endgames | Lichess Syzygy tablebase API, up to 7 pieces | Free API |
| Game phases | Lichess "Divider" algorithm | Small, easy to port |
| Tactic motifs (fork, pin…) | `lichess-puzzler` `cook.py`: use the ideas, re-implement in TypeScript | Reference |

**Effort estimate**

| Stage | Effort |
|---|---|
| Solid v1 (import, analyse, review screen) | 1–2 weeks of focused work |
| Polished "know everything" version with the insights dashboard | 3–5 weeks |
| Tactics trainer | Fits in afterwards with no rework, because of the pipeline design in §5 |

---

## 2. How Game Review actually works

```
PGN ─► replay moves ─► one FEN per ply ─► Stockfish eval (MultiPV 2–3, WDL)
    ─► convert to win% ─► compare before/after each move ─► classify
    ─► aggregate: accuracy, phases, key moments, time, tactics ─► UI
```

### 2.1 Engine (UCI)

The commands sent to Stockfish:

```
setoption name MultiPV value 3
setoption name UCI_ShowWDL value true
position fen <fen>
go nodes 1500000     # deterministic. Alternatively: go depth 18 / go movetime 800
```

- **Parse the last `info … multipv k score cp|mate … wdl … pv …` line for each line number.** UCI reports scores from the side to move, so normalise them to White's point of view.
- **Treat mate scores as win% 100 or 0.**
- **Use MultiPV ≥ 2.** The second line is how we detect only-moves ("Great") and critical moments.

**Speed, rough estimate for 80 plies**

| Setup | Time |
|---|---|
| Single-threaded WASM, depth ~18 | 2–6 min |
| Multi-threaded WASM | ~1–2 min |
| Native Stockfish | under 1 min |

- **Multi-threaded WASM needs `SharedArrayBuffer`.** That requires these headers: `COOP: same-origin`, `COEP: require-corp`. Vite can set them locally.
- **Cache every eval by FEN in IndexedDB.** Re-opening a game is then instant, and positions repeated across games (mostly openings) are free.
- **The Lichess cloud-eval API is a useful pre-cache, not a replacement.** It returns evals for positions it has already seen, mostly openings, and is rate-limited.

### 2.2 Win% (Lichess) ✅

```
win% = 50 + 50 · (2 / (1 + e^(−0.00368208 · cp)) − 1)        cp clamped ±1000
```

Alternative: Stockfish's WDL output gives expected points directly: `(W + D/2) / 1000`.

### 2.3 Move classification

**chess.com publishes this table, based on expected points lost by the move (0–1 scale):**

| Class | Points lost |
|---|---|
| Best | 0 (engine's top move) |
| Excellent | ≤ 0.02 |
| Good | ≤ 0.05 |
| Inaccuracy | ≤ 0.10 |
| Mistake | ≤ 0.20 |
| Blunder | > 0.20 |

**Lichess uses win-chance drops instead** ✅ (`modules/tree/Advice.scala`). On a −1..1 scale the thresholds are 0.1, 0.2 and 0.3, which equal 5, 10 and 15 win% points.

chess.com also scales its classifications by rating. We can do the same with a small multiplier per rating band.

**Special classes (Chesskit-style rules, made more precise):**

- **Book:** the position after the move is in the openings dataset.
- **Brilliant:**
  - The move is best or near-best (loss ≤ 0.02).
  - It is a real piece sacrifice. Test this by playing out the engine PV and checking that material is lost.
  - The mover is not losing afterwards.
  - The mover was not already completely winning (best line under ~97%).
- **Great:**
  - The move is near-best.
  - It is not a simple recapture.
  - It is either the *only* good move (gap to the second line > 10 win%) or it flips the result (crosses 50%).
- **Miss:** the opponent's previous move dropped ≥ 10–20 win% points, and your reply fails to capture most of that gain.
- **Forced:** the only legal move. Shown, but not counted in accuracy.

### 2.4 Accuracy (Lichess formula) ✅

- **Per-move accuracy:** `acc = 103.1668·e^(−0.04354·Δwin) − 3.1669 + 1`, clamped to 0..100. It is 100 if the move gained win%.
- **Game accuracy** is the average of two numbers:
  - a volatility-weighted mean, where each move is weighted by the std-dev of win% in a sliding window, clamped to 0.5–12;
  - the harmonic mean, which punishes blunders.
- **Per-phase accuracy** uses the same formula on the plies inside each phase.

This will be close to chess.com's accuracy, but not identical. chess.com's CAPS2 formula is not public.

### 2.5 Estimated game rating

chess.com does not publish how it computes this. Two options:

- **Simple:** fit a curve from average win% loss to rating using a dataset of rated games that have evals. Lichess's open database has `%eval` comments.
- **Rigorous:** Ken Regan's *Intrinsic Performance Rating*, which models how likely each move choice is.

Show the result as a range ("≈1450 ± 150"), not a precise number.

---

## 3. "Know everything about the game": full feature inventory

### Per-move
- Classification with an icon on the board square.
- Eval before and after.
- Best move with an arrow.
- Top 3 engine lines.
- Win% swing.
- Time spent on the move.
- Tactic tags.
- One-line explanation.

### Per-game
- **Report card:** accuracy for each player, plus a count of each move class.
- **Estimated game rating.**
- **Eval graph:** click a point to jump to that position. Shaded by phase, with markers for blunders and key moments.
- **Phases:** the opening, middlegame and endgame boundaries (Divider), and accuracy within each phase.
- **Opening:**
  - Name and ECO code.
  - The move where you left theory.
  - How masters and Lichess players continue from your position (explorer API).
- **Key moments:** turning points, missed wins, only-moves you found, and critical positions.
- **Time:**
  - Clock graph.
  - Longest thinks, and whether they were spent in critical positions.
  - Fast blunders (< 2 s).
  - Moves made in time trouble.
  - Time compared with the opponent.
- **Material:** material balance over the game, captured pieces, and imbalances such as the bishop pair or being an exchange up.
- **Endgame:**
  - A tablebase verdict with ≤ 7 pieces ("this was a theoretical draw").
  - Moves that turned a win into a draw.
- **Positional context** (heuristic): king safety, pawn structure (isolated, doubled, passed), piece activity.
- **Retry mode:** "find the better move" at each of your mistakes.
- **Export:** an annotated PGN with `[%eval]`, classification symbols and comments.

### Across games
- Accuracy and rating trends.
- Opening repertoire: results by colour and opening, and where you leave theory.
- Blunder rate by phase, time control and clock pressure.
- Tactic motifs you miss most often ("you miss forks 3× more than pins").
- Endgame conversion rate.
- Time-management profile.

### Explanations
- **Rule-based templates** built from facts: classification, PV, tags and eval swing.
  - Example: *"Blunder: hangs the knight on f3. Best was Qd1 (+0.2)."*
  - This approach can't invent false facts.
- **Optional LLM rephrasing later**, strictly limited to those same facts.

---

## 4. Recommended stack

| Layer | Choice | Why |
|---|---|---|
| App | **Vite, React, TypeScript** | Fast and simple. Everything runs locally, so we start with no backend. |
| Chess logic and PGN | **chessops** (niklasf, GPL-3.0) | Used by Lichess. Handles variation trees, and parses `%clk`/`%eval` comments. |
| Board | **chessground** (Lichess, GPL-3.0) | The best board available: smooth, arrows, highlights, about 10 kB. Fallback: react-chessboard (MIT). |
| Engine | **stockfish.js 17** in a **Web Worker pool** | GPL-3.0. Lite build for speed, full NNUE build for accuracy. |
| Storage | **IndexedDB via Dexie** | Caches games, evals and analysis offline. Reactive queries. |
| Charts | **Hand-built SVG with d3-scale / visx** | Eval and clock graphs with our own look, not generic Recharts styling. |
| State | Zustand for UI, TanStack Query for fetching | |
| Styling | CSS variables as design tokens, plus vanilla CSS modules or Tailwind | No off-the-shelf component kit, so the look stays our own. |
| Later | Optional local native-engine bridge, or a **Tauri** desktop wrapper | 5–10× faster analysis. en-croissant (GPL-3.0) is the reference. |

**Licensing:** Stockfish, chessground and chessops are all GPL-3.0, so the app is GPL-3.0. That is fine for a personal or open-source tool. We re-implement the Lichess and Chesskit formulas ourselves, because their code is AGPL.

---

## 5. Architecture for extensibility

### 5.1 Data model

Positions are stored once and shared across games.

```
Game       { id, source: 'chesscom'|'lichess'|'pgn', sourceId, white, black, ratings,
             result, termination, timeControl, timeClass, playedAt, pgn }
Ply        { gameId, index, san, uci, fenBefore, fenAfter, clockMs?, timeSpentMs? }
Position   { fenKey, evals: EngineEval[] }                      // shared cache
EngineEval { engine, version, nodes|depth, multipv, lines:[{ cp|mate, wdl, pv[] }] }
Annotation { gameId, plyIndex?, passId, passVersion, data }    // all derived facts
```

### 5.2 Pipeline of analysis "passes"

Each pass is a small module with a fixed shape:

```ts
interface AnalysisPass<T> {
  id: string; version: number;
  requires: string[];               // other pass ids
  scope: 'ply' | 'game';
  run(ctx: PassContext): Promise<T>;
}
```

How the runner behaves:
- It orders passes by their dependencies (a DAG).
- It skips a pass when a cached annotation already exists for the same `passId` and `version`.
- It streams progress to the UI.

**v1 passes:**
- `engine`
- `winprob`
- `opening`
- `phase`
- `classify`
- `accuracy`
- `keyMoments`
- `time`
- `material`
- `tablebase`
- `tactics` (motif tagger)
- `explain`

**Views and plugins.** A feature registers `{ passes, views, routes }`. Some examples of features built this way:

- **Tactics trainer (later):**
  - Adds a `puzzles` pass. It selects your Mistake, Blunder and Miss plies where a single best move wins clearly.
  - Stores `Puzzle { fen, solution, motifs, sourceGame }`.
  - Schedules reviews with **FSRS** spaced repetition (`ts-fsrs`, MIT).
- **Insights dashboard:** queries `Annotation` across games. A new metric only needs a new view.
- **New game source** (e.g. Lichess): implement `GameSource.fetch()`.
- **New engine** (native or cloud): implement `EngineProvider`.

---

## 6. Design language

### Principles
- **The board and the data are the visual interest.** Everything else is quiet.
- **One accent colour.** Flat surfaces, hairline borders, small 2–4 px radii. Depth comes from borders and layering, not shadows.
- **None of these:** gradients, glows, glassmorphism, emoji, sparkle icons, pulsing elements.
- **Typography carries the hierarchy.** Use tabular numerals for every number and for move notation.
- **4 px spacing grid:** 4, 8, 12, 16, 24, 32, 48.
- **Custom SVG glyphs for move classes:** one stroke weight, and every class always has both a colour and a symbol, so colour-blind users can tell them apart.
- **Motion only where it means something:** piece slides, and the cursor moving along the graph.

### Recommended direction: "Scorebook"

The look of a printed scoresheet or chess book, kept modern and precise.

**Type**
- Headings: a serif such as Newsreader or Source Serif 4.
- Interface text: IBM Plex Sans or Inter Tight.
- Moves and numbers: IBM Plex Mono or JetBrains Mono.

**Light theme ("Paper")**
- Background `#F4F1EA`, text `#1B1A17`, rules `#D9D4C7`.
- Single accent: oxblood `#8C2F2B`.

**Dark theme ("Study")**
- Background `#15161A`, surface `#1D1F24`, text `#E7E5DF`.
- Same accent, lightened to `#C2564F`.

**Board:** a muted, flat two-tone, such as `#E6D8B8` / `#9AA67A`, or a slate option.

**Layout**
- The move list looks like a scoresheet: numbered rows with annotations in the margin.
- The eval graph runs as a wide strip, the main visual element of the page.
- The report card uses typographic stat blocks rather than chart widgets.

**Classification colours** (each always paired with its glyph)

| Class | Colour | Glyph |
|---|---|---|
| Brilliant | `#1BACA6` | !! |
| Great | `#5B8BB8` | ! |
| Best | `#7FA650` | ★ |
| Excellent / Good | `#9AA67A` / grey | ● |
| Book | `#A88B67` | book |
| Inaccuracy | `#E3B341` | ?! |
| Mistake | `#E58F2A` | ? |
| Miss | `#C86B6B` | × |
| Blunder | `#CA3431` | ?? |

**Alternative: "Instrument."** A dark, technical style: graphite background, petrol-teal accent `#2F8F9D`, IBM Plex Sans and Mono, and dense instrument-panel layouts.

### Screens (v1)
1. **Library:** enter a chess.com username, then browse a list of games with filters (time class, result, opening, accuracy).
2. **Review:** board with eval bar, scoresheet move list, eval graph, report card, key moments and engine lines.
3. **Game insights tab:** phases, time, material, opening and endgame.
4. **Settings:** engine strength (fast / balanced / deep), theme, board and pieces.

---

## 7. Roadmap

| Milestone | Scope |
|---|---|
| **M1: Foundation** | Vite app, design tokens, chessground board, chessops PGN, Dexie schema, chess.com importer |
| **M2: Engine** | Worker pool, UCI parser, eval cache, progress UI, and the `engine`, `winprob`, `opening` and `phase` passes |
| **M3: Review** | Classification (including Brilliant, Great and Miss), accuracy, eval graph, scoresheet, report card, key moments, explanations |
| **M4: Depth** | Time analysis, material, tablebase, tactic tagger, retry mode, PGN export |
| **M5: Across games** | Insights dashboard: openings, trends, recurring mistakes |
| **M6: Trainer** | Puzzles from your own games, with FSRS scheduling |

## 8. Open decisions
1. Browser only (WASM), or also a native-engine path or Tauri desktop app for speed?
2. Design direction: Scorebook (editorial) or Instrument (technical)? Light or dark by default?
3. Run it only locally, or host it publicly (which brings GPL source obligations)?
4. Which repository: a new one?
5. LLM-written explanations: never, optional, or local model only?

## Sources
- chess.com classification: https://support.chess.com/en/articles/8572705-how-are-moves-classified-what-is-a-blunder-or-brilliant
- chess.com API: https://www.chess.com/news/view/published-data-api
- Lichess accuracy: https://lichess.org/page/accuracy · `lila/modules/analyse/.../AccuracyPercent.scala` · `lila/modules/tree/.../Advice.scala`
- Lichess Divider: https://github.com/lichess-org/scalachess
- Openings: https://github.com/lichess-org/chess-openings · Tablebase: https://github.com/lichess-org/lila-tablebase
- Chesskit (AGPL-3.0): https://github.com/GuillaumeSD/Chesskit · freechess: https://github.com/WintrCat/freechess
- en-croissant (GPL-3.0): https://github.com/franciscoBSalgueiro/en-croissant
- lichess-puzzler (AGPL-3.0): https://github.com/ornicar/lichess-puzzler
- stockfish.js: https://github.com/nmrugg/stockfish.js · chessground: https://github.com/lichess-org/chessground · chessops: https://github.com/niklasf/chessops
- FSRS: https://github.com/open-spaced-repetition/ts-fsrs
