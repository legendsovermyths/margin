import type { StudyChapter, StudyRow } from '@margin/app/db/rows';
import { getStore } from '../../data/store';
import { newId, newStudy, patchChapter, withChapter, withoutChapter } from './logic';

export { EMPTY_PGN, studyPgn } from './logic';

// Studies are the desktop's StudyRow documents in the shared store, so they sync both ways.

// Writes go one at a time so an autosave can't overwrite a rename made a moment earlier.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task);
  queue = next.catch(() => undefined);
  return next;
}

async function modify(studyId: string, f: (s: StudyRow) => StudyRow): Promise<void> {
  const store = await getStore();
  const s = await store.getStudy(studyId);
  if (s) await store.putStudy(f(s));
}

export function createStudy(name: string, first?: Omit<StudyChapter, 'id'>): Promise<{ study: StudyRow; chapter: StudyChapter }> {
  return serial(async () => {
    const study = newStudy(name, first, Date.now());
    await (await getStore()).putStudy(study);
    return { study, chapter: study.chapters[0]! };
  });
}

export function addChapter(studyId: string, ch: Omit<StudyChapter, 'id'>): Promise<StudyChapter> {
  return serial(async () => {
    const chapter: StudyChapter = { ...ch, id: newId() };
    await modify(studyId, (s) => withChapter(s, chapter, Date.now()));
    return chapter;
  });
}

export function saveChapter(studyId: string, chapterId: string, patch: Partial<Omit<StudyChapter, 'id'>>): Promise<void> {
  return serial(() => modify(studyId, (s) => patchChapter(s, chapterId, patch, Date.now())));
}

export function renameStudy(studyId: string, name: string): Promise<void> {
  return serial(() => modify(studyId, (s) => ({ ...s, name, updatedAt: Date.now() })));
}

export function deleteChapter(studyId: string, chapterId: string): Promise<void> {
  return serial(async () => {
    await modify(studyId, (s) => withoutChapter(s, chapterId, Date.now()));
    await (await getStore()).deleteChapterReviews(studyId, chapterId);
  });
}

export function deleteStudy(studyId: string): Promise<void> {
  return serial(async () => (await getStore()).deleteStudy(studyId));
}
