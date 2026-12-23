import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { createTree, pgnToTree, treeToPgn } from '@margin/core/analysis/tree';
import { db, type StudyChapter, type StudyRow } from '../../db/schema';
import { IconClose, IconPlus } from '../../design/icons';
import { addChapter, createStudy, deleteChapter, deleteStudy, renameStudy, saveChapter, studyPgn } from './studies';
import { startDue } from '@margin/app/analysis/practise';
import { useDue } from './practiseStorage';
import { useBoard } from './store';

/** Local studies: named collections of chapters, each a PGN with variations and notes. Autosaved. */
export function StudiesSidebar({ onClose }: { onClose(): void }) {
  const studies = useLiveQuery(() => db.studies.orderBy('updatedAt').reverse().toArray(), []);
  const source = useBoard((s) => s.source);
  const load = useBoard((s) => s.load);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<string>();
  const [confirm, setConfirm] = useState<string>();
  const due = useDue();

  const openChapter = (s: StudyRow, c: StudyChapter) => {
    const imported = pgnToTree(c.pgn);
    load(imported?.root ?? createTree(), {
      headers: imported?.headers ?? {},
      orientation: c.orientation,
      source: { kind: 'chapter', studyId: s.id, chapterId: c.id, title: `${s.name} · ${c.name}` },
    });
  };

  const saveCurrentAsStudy = async () => {
    const st = useBoard.getState();
    const { study, chapter } = await createStudy(`Study ${(studies?.length ?? 0) + 1}`, {
      name: st.source.title ?? 'Chapter 1',
      pgn: treeToPgn(st.root, st.headers),
      orientation: st.orientation,
    });
    setOpen((o) => ({ ...o, [study.id]: true }));
    setEditing(study.id);
    useBoard.getState().setSource({ kind: 'chapter', studyId: study.id, chapterId: chapter.id, title: `${study.name} · ${chapter.name}` });
  };

  const addCurrentAsChapter = async (s: StudyRow) => {
    const st = useBoard.getState();
    const ch = await addChapter(s.id, { name: `Chapter ${s.chapters.length + 1}`, pgn: treeToPgn(st.root, st.headers), orientation: st.orientation });
    useBoard.getState().setSource({ kind: 'chapter', studyId: s.id, chapterId: ch.id, title: `${s.name} · ${ch.name}` });
  };

  return (
    <aside className="studies">
      <header className="studies-head">
        <h2 className="serif studies-title">Studies</h2>
        <button className="icon-btn" onClick={onClose} title="Hide studies" aria-label="Hide studies">
          <IconClose />
        </button>
      </header>
      <button className="studies-new" onClick={() => void saveCurrentAsStudy()}>
        <IconPlus /> {source.kind === 'chapter' ? 'New study from this board' : 'Save board as a new study'}
      </button>
      {due.total > 0 && (
        <button className="studies-new studies-due" onClick={() => void startDue()} title="Positions you missed that are back for practice">
          Practise {due.total === 1 ? '1 position' : `${due.total} positions`}
        </button>
      )}
      <div className="studies-list">
        {studies?.length === 0 && <p className="t-3 studies-empty">Studies keep lines, notes and arrows you want to come back to. Everything is saved on this Mac.</p>}
        {studies?.map((s) => {
          const isOpen = open[s.id] ?? source.studyId === s.id;
          return (
            <div key={s.id} className="study">
              <div className="study-row">
                {editing === s.id ? (
                  <input
                    className="field-input study-name-input"
                    defaultValue={s.name}
                    autoFocus
                    onBlur={(e) => {
                      if (e.target.value.trim()) void renameStudy(s.id, e.target.value.trim());
                      setEditing(undefined);
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  />
                ) : (
                  <button className="study-name" onClick={() => setOpen((o) => ({ ...o, [s.id]: !isOpen }))} onDoubleClick={() => setEditing(s.id)} title="Double-click to rename">
                    {s.name}
                  </button>
                )}
                {due.byStudy.has(s.id) && (
                  <button className="study-due" onClick={() => void startDue(s.id)} title="Practise what is due in this study">
                    {due.byStudy.get(s.id)} due
                  </button>
                )}
                <span className="study-count mono t-3">{s.chapters.length}</span>
              </div>
              {isOpen && (
                <div className="chapters">
                  {s.chapters.map((c) => (
                    <div key={c.id} className="chapter-row">
                      {editing === `c:${c.id}` ? (
                        <input
                          className="field-input study-name-input"
                          defaultValue={c.name}
                          autoFocus
                          onBlur={(e) => {
                            const name = e.target.value.trim();
                            if (name) {
                              void saveChapter(s.id, c.id, { name });
                              if (source.chapterId === c.id) useBoard.getState().setSource({ ...source, title: `${s.name} · ${name}` });
                            }
                            setEditing(undefined);
                          }}
                          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                        />
                      ) : (
                        <button
                          className={`chapter ${source.chapterId === c.id ? 'is-current' : ''}`}
                          onClick={() => openChapter(s, c)}
                          onDoubleClick={() => setEditing(`c:${c.id}`)}
                          title="Double-click to rename"
                        >
                          {c.name}
                        </button>
                      )}
                      <button
                        className="chapter-del t-3"
                        onClick={() => {
                          if (confirm === c.id) void deleteChapter(s.id, c.id);
                          else setConfirm(c.id);
                        }}
                        onMouseLeave={() => confirm === c.id && setConfirm(undefined)}
                      >
                        {confirm === c.id ? 'Delete?' : '×'}
                      </button>
                    </div>
                  ))}
                  <div className="study-actions">
                    <button onClick={() => void addCurrentAsChapter(s)}>Add this board</button>
                    <button
                      onClick={() =>
                        void addChapter(s.id, { name: `Chapter ${s.chapters.length + 1}`, pgn: treeToPgn(createTree()), orientation: 'white' }).then((c) => openChapter({ ...s, chapters: [...s.chapters, c] }, c))
                      }
                    >
                      Empty chapter
                    </button>
                    <button
                      onClick={() =>
                        void window.margin.app.saveFile({ defaultName: `${s.name.replace(/[^\w.-]+/g, '_')}.pgn`, content: studyPgn(s), filters: [{ name: 'PGN', extensions: ['pgn'] }] })
                      }
                    >
                      Export
                    </button>
                    <button
                      onClick={() => {
                        if (confirm === s.id) {
                          void deleteStudy(s.id);
                          if (source.studyId === s.id) useBoard.getState().setSource({ kind: 'scratch' });
                        } else setConfirm(s.id);
                      }}
                      onMouseLeave={() => confirm === s.id && setConfirm(undefined)}
                    >
                      {confirm === s.id ? 'Delete study?' : 'Delete'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
