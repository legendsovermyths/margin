import { db, type StudyChapter, type StudyRow } from '../../db/schema';

const id = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const EMPTY_PGN = '[Event "?"]\n[Result "*"]\n\n*';

export async function createStudy(name: string, first?: Omit<StudyChapter, 'id'>): Promise<{ study: StudyRow; chapter: StudyChapter }> {
  const chapter: StudyChapter = { id: id(), name: first?.name ?? 'Chapter 1', pgn: first?.pgn ?? EMPTY_PGN, orientation: first?.orientation ?? 'white' };
  const study: StudyRow = { id: id(), name, createdAt: Date.now(), updatedAt: Date.now(), chapters: [chapter] };
  await db.studies.add(study);
  return { study, chapter };
}

export async function addChapter(studyId: string, ch: Omit<StudyChapter, 'id'>): Promise<StudyChapter> {
  const chapter: StudyChapter = { ...ch, id: id() };
  await db.studies.where('id').equals(studyId).modify((s) => {
    s.chapters.push(chapter);
    s.updatedAt = Date.now();
  });
  return chapter;
}

export async function saveChapter(studyId: string, chapterId: string, patch: Partial<Omit<StudyChapter, 'id'>>): Promise<void> {
  await db.studies.where('id').equals(studyId).modify((s) => {
    const c = s.chapters.find((x) => x.id === chapterId);
    if (c) Object.assign(c, patch);
    s.updatedAt = Date.now();
  });
}

export async function renameStudy(studyId: string, name: string): Promise<void> {
  await db.studies.update(studyId, { name, updatedAt: Date.now() });
}

export async function deleteStudy(studyId: string): Promise<void> {
  await db.transaction('rw', db.studies, db.studyReview, async () => {
    await db.studies.delete(studyId);
    await db.studyReview.where('studyId').equals(studyId).delete();
  });
}

export async function deleteChapter(studyId: string, chapterId: string): Promise<void> {
  await db.studies.where('id').equals(studyId).modify((s) => {
    s.chapters = s.chapters.filter((c) => c.id !== chapterId);
    s.updatedAt = Date.now();
  });
  await db.studyReview.where('studyId').equals(studyId).filter((r) => r.chapterId === chapterId).delete();
}

/** All chapters as one multi-game PGN, each tagged with the study and chapter names. */
export function studyPgn(s: StudyRow): string {
  return s.chapters
    .map((c) => {
      const body = c.pgn.replace(/^\[Event "[^"]*"\]\n?/m, '');
      return `[Event "${s.name.replace(/"/g, "'")}: ${c.name.replace(/"/g, "'")}"]\n${body.trim()}`;
    })
    .join('\n\n');
}
