import type { Color, Game, Ply } from '@margin/core/types';
import type { ReviewBundle } from '@margin/core/sync/records';
import type { SyncStore } from '@margin/app/sync/store';
import type { CoachRow, MarginDB, OutboxRow, OwnPuzzleLineRow, PuzzleAttemptRow, PuzzleReviewRow, StudyReviewRow, StudyRow } from '../db/schema';
import { asRemote } from './tracking';

async function deleteGameRows(db: MarginDB, id: string): Promise<void> {
  await db.games.delete(id);
  await db.plies.where('gameId').equals(id).delete();
  await db.annotations.where('gameId').equals(id).delete();
  await db.gameSummary.delete(id);
  await db.coach.delete(id);
}

/**
 * The desktop's sync storage on IndexedDB. Local changes reach the outbox
 * through Dexie hooks (tracking.ts); pulled changes run inside `asRemote`
 * transactions, which the hooks skip.
 */
export function dexieSyncStore(db: MarginDB): SyncStore {
  return {
    getMeta: async <T>(key: string) => (await db.meta.get(key))?.value as T | undefined,
    putMeta: async (key, value) => void (await db.meta.put({ key, value })),

    outboxBatch: (limit, except) => db.outbox.orderBy('at').filter((o) => !except?.has(o.table)).limit(limit).toArray(),
    outboxGet: (key) => db.outbox.get(key),
    async outboxPut(rows: OutboxRow[], opts) {
      await db.transaction('rw', db.outbox, async () => {
        const waiting = opts?.keepWaiting ? new Set((await db.outbox.toArray()).map((o) => o.key)) : new Set<string>();
        await db.outbox.bulkPut(rows.filter((r) => !waiting.has(r.key)));
      });
    },
    async outboxSent(rows) {
      await db.transaction('rw', db.outbox, async () => {
        for (const o of rows) {
          const cur = await db.outbox.get(o.key);
          if (cur && cur.at === o.at) await db.outbox.delete(o.key);
        }
      });
    },

    getGame: (id) => db.games.get(id),
    allGames: () => db.games.toArray(),
    async reviewParts(gameId) {
      const [annotations, summary, coach] = await Promise.all([
        db.annotations.where('gameId').equals(gameId).toArray(),
        db.gameSummary.get(gameId),
        db.coach.get(gameId),
      ]);
      return { annotations, summary, coach };
    },
    coachCreatedAt: async (gameId) => (await db.coach.get(gameId))?.createdAt,
    remotePutGame: (game: Game, plies: Ply[]) =>
      asRemote(db, [db.games, db.plies], async () => {
        await db.games.put(game);
        await db.plies.bulkPut(plies);
      }),
    remoteSetMyColor: (gameId: string, color: Color) => asRemote(db, [db.games], async () => void (await db.games.update(gameId, { myColor: color }))),
    remoteDeleteGame: (gameId) => asRemote(db, [db.games, db.plies, db.annotations, db.gameSummary, db.coach], () => deleteGameRows(db, gameId)),
    remotePutReview: (gameId: string, b: ReviewBundle) =>
      asRemote(db, [db.games, db.annotations, db.gameSummary, db.coach], async () => {
        await db.annotations.where('gameId').equals(gameId).delete();
        const now = Date.now();
        await db.annotations.bulkPut(b.annotations.map((a) => ({ gameId, passId: a.passId, passVersion: a.passVersion, stamp: a.stamp, data: a.data, createdAt: now })));
        if (b.summary) await db.gameSummary.put(b.summary as never);
        if (b.coach) await db.coach.put(b.coach as CoachRow);
        await db.games.update(gameId, { analysedAt: b.analysedAt, analysedWith: b.analysedWith });
      }),

    getStudy: (id) => db.studies.get(id),
    allStudies: () => db.studies.toArray(),
    remotePutStudy: (s: StudyRow) => asRemote(db, [db.studies], async () => void (await db.studies.put(s))),
    remoteDeleteStudy: (id) =>
      asRemote(db, [db.studies, db.studyReview], async () => {
        await db.studies.delete(id);
        await db.studyReview.where('studyId').equals(id).delete();
      }),

    getStudyReview: (id) => db.studyReview.get(id),
    allStudyReviews: () => db.studyReview.toArray(),
    remotePutStudyReview: (r: StudyReviewRow) => asRemote(db, [db.studyReview], async () => void (await db.studyReview.put(r))),
    remoteDeleteStudyReview: (id) => asRemote(db, [db.studyReview], () => db.studyReview.delete(id)),

    attemptByUid: (uid) => db.puzzleAttempts.where('uid').equals(uid).first(),
    allAttempts: () => db.puzzleAttempts.toArray(),
    remoteAddAttempt: (a: PuzzleAttemptRow) => asRemote(db, [db.puzzleAttempts], async () => void (await db.puzzleAttempts.add(a))),

    getPuzzleReview: (id) => db.puzzleReview.get(id),
    allPuzzleReviews: () => db.puzzleReview.toArray(),
    remotePutPuzzleReview: (r: PuzzleReviewRow) => asRemote(db, [db.puzzleReview], async () => void (await db.puzzleReview.put(r))),
    remoteDeletePuzzleReview: (id) => asRemote(db, [db.puzzleReview], () => db.puzzleReview.delete(id)),

    getOwnLine: (id) => db.ownPuzzleLines.get(id),
    allOwnLines: () => db.ownPuzzleLines.toArray(),
    remotePutOwnLine: (l: OwnPuzzleLineRow) => asRemote(db, [db.ownPuzzleLines], async () => void (await db.ownPuzzleLines.put(l))),
  };
}
