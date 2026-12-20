`puzzles.tsv.gz` holds 1,098,543 puzzles from the [Lichess puzzle database](https://database.lichess.org/#puzzles), which is released under CC0. They were selected by `scripts/build-puzzles.py` and every solution move was re-checked with Stockfish 19 by `scripts/verify-puzzles.py` (see docs/ARCHITECTURE.md §10).

The first line lists the theme names. Each row after it has these tab-separated columns:

| Column | Contents |
|---|---|
| `id` | Puzzle id |
| `fen` | Position before the opponent's move |
| `moves` | Moves in UCI notation. The first is the opponent's move; the rest are the solution. |
| `rating` | Puzzle rating |
| `rd` | Rating deviation |
| `popularity` | Popularity score |
| `plays` | Number of times played |
| `themeIdx` | Comma-separated indices into the theme list |
| `game` | Game path on lichess.org |
