import { useLiveQuery } from 'dexie-react-hooks';
import { dueByStudy, setPractiseStorage } from '@margin/app/analysis/practise';
import { db } from '../../db/schema';

setPractiseStorage({
  allStudies: () => db.studies.toArray(),
  allStudyReviews: () => db.studyReview.toArray(),
  getStudyReview: (id) => db.studyReview.get(id),
  putStudyReview: async (r) => void (await db.studyReview.put(r)),
  deleteStudyReview: (id) => db.studyReview.delete(id),
});

/** How many missed positions are back, by study. */
export function useDue(): { byStudy: ReadonlyMap<string, number>; total: number } {
  const due = useLiveQuery(async () => {
    const now = Date.now();
    const reviews = await db.studyReview.where('dueAt').belowOrEqual(now).toArray();
    return dueByStudy(reviews.length ? await db.studies.toArray() : [], reviews, now);
  }, []);
  const byStudy = new Map([...(due ?? [])].map(([id, r]) => [id, r.length]));
  return { byStudy, total: [...byStudy.values()].reduce((a, b) => a + b, 0) };
}
