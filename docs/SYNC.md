# Cloud sync

Signing in is optional. Without an account Margin works exactly as before, entirely on this computer. With one, the data below follows you to every device signed in to the same account. This document is the contract any client must follow, including a future mobile app.

## Principles

- **Local first.** The app always reads and writes its own database. Sync runs in the background (on sign-in, at start, a few seconds after a change, every five minutes and on **Sync now**) and never blocks the interface.
- **Nothing secret leaves the machine.** Not synced:
  - the Lichess token;
  - the engine path, threads and hash;
  - the shared evaluation cache (`positions`) and the tablebase cache.
- **Every user sees only their own rows.** Row-level security restricts every table to `user_id = auth.uid()`.
- **Deleting an account** (Settings → Account) calls `delete_my_account()`. That removes the user and, through foreign keys, every row they own. Data on the computer stays.

## Server

Supabase: Postgres, Auth and PostgREST. The schema is in `supabase/migrations/`.

Every table has the same columns:

| Column | Meaning |
|---|---|
| `user_id` | Owner (`auth.users`). |
| `id` | The record's key within the user's data. |
| `data` | The record as JSON; `null` for a tombstone. |
| `blob` | Optional base64 of gzip'd JSON (game reviews only). |
| `client_updated_at` | When the client changed it, ms since epoch. A trigger keeps the stored row if an incoming write is older, so an older write never replaces a newer one. |
| `deleted` | Tombstone, so a deletion reaches every device. |
| `updated_at` | Set by the server on every write. Clients pull rows with `updated_at` at or after their last pull, less 10 seconds. Re-reading is harmless because applying a row is idempotent. |

Writes are upserts on `(user_id, id)`.

## Tables and records

| Table | `id` | `data` | `client_updated_at` | When the remote copy is applied |
|---|---|---|---|---|
| `settings` | setting key, or a training record (below) | `{ "value": … }` | when the user changed it on that device | if newer than the local change |
| `games` | game id (`chesscom:<id>` or `pgn:<hash>`) | the game without `analysedAt` / `analysedWith`; moves are rebuilt from `pgn` | the import time; tombstones use the deletion time | missing locally: added. Tombstone newer than the local import: game and everything about it deleted. `myColor` follows. |
| `game_reviews` | game id | `ReviewMeta`: `{ format, analysedAt, analysedWith, recapAt }` | `max(analysedAt, recapAt)` | a higher `format`, then newer analysis, then newer recap; the bundle in `blob` is fetched only then |
| `studies` | study id | the study with its chapters (PGN) | the study's `updatedAt` | if newer |
| `puzzle_attempts` | attempt `uid` (UUID) | the attempt, including the puzzle and, where they apply, its `daily`, `mode`, `rush` and `set` tags | the attempt time | if not already present (append-only) |
| `puzzle_review` | puzzle id | `{ puzzleId, step, dueAt, updatedAt }` | `updatedAt` | if newer; tombstone when the puzzle graduates |
| `study_review` | `study\|chapter\|kind\|fenKey` | `{ id, studyId, chapterId, kind, fenKey, step, dueAt, updatedAt }` | `updatedAt` | if newer; tombstone when the position graduates, or its study or chapter is deleted |
| `reports` | `game id:ply` | a "This looks wrong" report: the position, what Margin said, the engine's lines and the note | when it was reported | if newer; tombstone when the reports are cleared |
| `own_puzzle_lines` | puzzle id | the engine-extended line | – | if not present (it is a cache) |

The settings that sync are listed in `SYNCED_SETTINGS` and `SYNCED_PREFERENCES` (`packages/core/sync/records.ts`):
- the theme, board, piece set, sound, my level, trying before the answer, where Next stops, short explanations, reading aloud, game summaries, analysis depth preset and chess.com username;
- the tactics trainer configuration, with the weekly goal and whether new games are reviewed automatically (`tactics.config`), and the analysis board's view toggles and explorer filters (`analysis.view`). "My games" is its own field, `myGames`, next to `explorerDb`, so versions that don't know it still read the record.

**Where you are in training** also travels in `settings`, as `tactics.today` (today's list and the open puzzle) and `tactics.practice` (`KEPT_RECORDS`), so no server change was needed. Each app keeps them in its `meta` table as `{ at, value }`, where `at` is the `client_updated_at`. The later `at` wins, but for today's list it isn't always the time of the change: a list not yet started is stamped just after the day began (`planStamp`), so it never replaces one you are in the middle of on another device. Clients that don't know these keys ignore them.

**You** adds two more of these records: `coach.focus` (what you chose to work on, since when, and how it went before) and `journey.seen` (the last milestone you closed). Everything else there is worked out from games and reviews on each device. chess.com's own best ratings and game counts (`chesscom.stats`) and when notifications were turned on (`journey.told`) stay in each device's `meta`.

Reviews from before summaries said how a game was played get `play` and `foundMotifs` filled in on each device from what is stored (`backfillPlay`), added to the summary as it is at that moment. That isn't sent as a change, because every device works out the same.

Training is handed over between devices, so the apps also sync when Tactics opens and when they come to the front, and send waiting changes as they are put away.

**The puzzle rating is not stored.** It is replayed from the attempts in time order (Glicko-2, `replayRating`), so devices that solved puzzles offline end with exactly the same rating.

**A table can be newer than the server.** `study_review` and `reports` were added in later migrations. On a server without them, their changes stay in the outbox and everything else syncs; the client looks for them again on every sync (`LATER_TABLES`). Add new tables the same way.

**One game, brought in twice.** A game pasted as PGN and the same game fetched from chess.com have different ids. After a pull that changed something, after an import and at start, `mergeDuplicates` (`packages/app/library/duplicates.ts`) keeps one copy of games with the same web address and the same moves: the fetched one, with the review if only the other had one. It picks the same copy on every device, and the other's deletion syncs as usual.

**A change waiting to upload wins.** If the outbox holds a change to the same record that is at least as new as the pulled row, the pulled row is skipped. This is how a deletion survives the pull that comes before the push.

## Review bundles (`game_reviews.blob`, format 4)

Base64 of gzip of this JSON:

```json
{
  "format": 4,
  "gameId": "chesscom:123",
  "analysedAt": 1797707646882,
  "analysedWith": "balanced",
  "annotations": [{ "passId": "classify", "passVersion": 7, "stamp": "v7|…", "data": {} }],
  "summary": {},
  "recap": {}
}
```

- **Formats 2 to 4** have the same shape as format 1. The number says how the evaluations were made: 2 knows about repetitions and the 50-move rule, 3 searches doubtful moves twice, 4 judges by the player's level. A review keeps the format of the app version that made it, so a corrected review always replaces an older one, and never the reverse.
- Bundles from older versions also carry `explanations` or `coach` (texts a model wrote, since retired); readers ignore them.
- `annotations` are the pipeline's pass outputs with their stamps, so a device whose passes match reuses them without re-running.
- The `engine` pass's evaluations are trimmed to the top 3 lines of 10 moves each. That is enough to show the board, eval bar, graph and lines without running Stockfish.
- A reviewed game is about 25–35 KB uploaded.
- A client that sees a `format` it does not know leaves the local review alone.

## Clients

The engine and sign-in are shared; each app supplies its storage and platform glue.

- `packages/core/sync/records.ts`: formats, conflict rules, rating replay, trimming and compression. Pure and unit-tested.
- `packages/app/sync/engine.ts`: `SyncEngine.seed()` queues everything already on the device the first time an account syncs there. `sync()` pulls (in `SYNC_TABLES` order), then pushes. Settings already in the cloud win over a device's untouched values. It talks to storage through `SyncStore` (`packages/app/sync/store.ts`), whose `remote…` methods apply pulled changes without queueing them again.
- `packages/app/sync/controller.ts`: `createSync()` holds the status, the schedule (every 5 minutes, and 4 s after a change), settings-change tracking and every sign-in method.
- **Desktop:** `apps/desktop/src/renderer/sync/store.ts` implements `SyncStore` on IndexedDB. `tracking.ts` uses Dexie hooks to record each local change in the `outbox` table once its transaction commits; pulled rows are written in "remote" transactions, which the hooks skip. `index.ts` supplies the client and settings.
- **Phone:** `packages/app/db/sqlStore.ts` (`SqlStore`) implements `SyncStore` on SQLite. Local writes queue their outbox row in the same transaction. `apps/mobile/src/sync/index.ts` supplies the client (session in the iOS keychain) and settings.

Sign-in:
- **Email and code only**, on both apps: `signInWithOtp` emails a 6-digit code (`supabase/templates/code.html`), and `verifyOtp` checks it. The same step creates the account for a new address. There are no links, no browser round trip and no social sign-in, so neither app registers a URL scheme for sign-in, and the App Store's Sign in with Apple rule (which applies only when another provider is offered) does not apply.
- **Session storage:** on the desktop, the main process keeps the session in `auth.bin`, encrypted with the OS keychain (`safeStorage`); without encryption it is kept in memory only. On the phone it is in the iOS keychain.

Signing out keeps local data. Signing in to a different account on the same device merges this device's data into that account.

## Configuration

The build reads two public values, `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, from the environment or a `.env.*.local` file. Row-level security, not the key, protects the data. Without them the Account section is hidden and nothing is sent anywhere. The renderer's Content-Security-Policy allows exactly that one origin. Setup steps are in [DEVELOPMENT.md](DEVELOPMENT.md#cloud-sync).
