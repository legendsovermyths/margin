import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { StudyChapter, StudyRow } from '@margin/app/db/rows';
import { createTree, pgnToTree, treeToPgn } from '@margin/core/analysis/tree';
import { Icon } from '../../design/icons';
import { oneColumn } from '../../design/Page';
import { confirm, prompt, showMenu, showMessage } from '../../design/sheet';
import { color, font, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import type { RootStackParams } from '../../navigation/types';
import { sharePgn } from './share';
import { startDue } from '@margin/app/analysis/practise';
import { useDue } from './PractiseNote';
import { useBoard, usePractice } from './store';
import { addChapter, createStudy, deleteChapter, deleteStudy, renameStudy, saveChapter, studyPgn } from './studies';

function chapterTitle(s: StudyRow, c: StudyChapter) {
  return `${s.name} · ${c.name}`;
}

/** Studies: named collections of chapters, each a PGN with variations and notes. Autosaved and synced. */
export function StudiesScreen({ navigation }: NativeStackScreenProps<RootStackParams, 'Studies'>) {
  const studies = useStoreQuery((st) => st.allStudies(), [], ['studies']);
  const source = useBoard((st) => st.source);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const due = useDue();
  const practiseDue = (studyId?: string) => {
    usePractice.getState().set({ active: false });
    void startDue(studyId).then((n) => n > 0 && navigation.goBack());
  };

  const openChapter = (s: StudyRow, c: StudyChapter) => {
    const imported = pgnToTree(c.pgn);
    usePractice.getState().set({ active: false });
    useBoard.getState().load(imported?.root ?? createTree(), {
      headers: imported?.headers ?? {},
      orientation: c.orientation,
      source: { kind: 'chapter', studyId: s.id, chapterId: c.id, title: chapterTitle(s, c) },
    });
    navigation.goBack();
  };

  const rename = (title: string, current: string, done: (name: string) => void) =>
    void prompt({ title, value: current }).then((name) => name && done(name));

  const saveCurrentAsStudy = async () => {
    const st = useBoard.getState();
    const { study, chapter } = await createStudy(`Study ${(studies?.length ?? 0) + 1}`, {
      name: st.source.title ?? 'Chapter 1',
      pgn: treeToPgn(st.root, st.headers),
      orientation: st.orientation,
    });
    setOpen((o) => ({ ...o, [study.id]: true }));
    useBoard.getState().setSource({ kind: 'chapter', studyId: study.id, chapterId: chapter.id, title: chapterTitle(study, chapter) });
    rename('Name this study', study.name, (name) => {
      void renameStudy(study.id, name);
      const cur = useBoard.getState().source;
      if (cur.studyId === study.id) useBoard.getState().setSource({ ...cur, title: `${name} · ${chapter.name}` });
    });
  };

  const addCurrentAsChapter = async (s: StudyRow) => {
    const st = useBoard.getState();
    const ch = await addChapter(s.id, { name: `Chapter ${s.chapters.length + 1}`, pgn: treeToPgn(st.root, st.headers), orientation: st.orientation });
    useBoard.getState().setSource({ kind: 'chapter', studyId: s.id, chapterId: ch.id, title: chapterTitle(s, ch) });
  };

  const studyMenu = (s: StudyRow) =>
    showMenu({
      title: s.name,
      items: [
        {
          label: 'Rename',
          onPress: () =>
            rename('Rename study', s.name, (name) => {
              void renameStudy(s.id, name);
              const cur = useBoard.getState().source;
              if (cur.studyId === s.id) {
                const c = s.chapters.find((x) => x.id === cur.chapterId);
                if (c) useBoard.getState().setSource({ ...cur, title: `${name} · ${c.name}` });
              }
            }),
        },
        { label: 'Export', onPress: () => exportStudy(s) },
        { label: 'Delete study', onPress: () => confirmDeleteStudy(s), destructive: true },
      ],
    });

  const exportStudy = (s: StudyRow) => void sharePgn(s.name, studyPgn(s)).catch((e: Error) => showMessage({ title: 'Could not export the study', message: e.message }));

  const confirmDeleteStudy = (s: StudyRow) =>
    void confirm({
      title: `Delete ${s.name}?`,
      message: s.chapters.length ? `Its ${s.chapters.length === 1 ? 'chapter' : `${s.chapters.length} chapters`} will be deleted on every device.` : 'It will be deleted on every device.',
      confirmLabel: 'Delete',
      destructive: true,
    }).then((ok) => {
      if (!ok) return;
      void deleteStudy(s.id);
      if (useBoard.getState().source.studyId === s.id) useBoard.getState().setSource({ kind: 'scratch' });
    });

  const chapterMenu = (s: StudyRow, c: StudyChapter) =>
    showMenu({
      title: c.name,
      items: [
        {
          label: 'Rename',
          onPress: () =>
            rename('Rename chapter', c.name, (name) => {
              void saveChapter(s.id, c.id, { name });
              const cur = useBoard.getState().source;
              if (cur.chapterId === c.id) useBoard.getState().setSource({ ...cur, title: `${s.name} · ${name}` });
            }),
        },
        {
          label: 'Delete chapter',
          destructive: true,
          onPress: () =>
            void confirm({ title: `Delete ${c.name}?`, confirmLabel: 'Delete', destructive: true }).then((ok) => {
              if (!ok) return;
              void deleteChapter(s.id, c.id);
              if (useBoard.getState().source.chapterId === c.id) useBoard.getState().setSource({ kind: 'scratch' });
            }),
        },
      ],
    });

  return (
    <ScrollView style={s.root} contentContainerStyle={s.body}>
      <Pressable onPress={() => void saveCurrentAsStudy()} style={({ pressed }) => [s.newRow, pressed && s.pressed]} accessibilityRole="button" testID="new-study">
        <Icon name="plus" color={color.text2} size={20} />
        <Text style={s.newText}>{source.kind === 'chapter' ? 'New study from this board' : 'Save board as a new study'}</Text>
      </Pressable>
      {due.total > 0 && (
        <Pressable onPress={() => practiseDue()} style={({ pressed }) => [s.newRow, pressed && s.pressed]} accessibilityRole="button" testID="practise-due">
          <Icon name="retry" color={color.text2} size={20} />
          <Text style={s.newText}>Practise {due.total === 1 ? '1 position' : `${due.total} positions`} you missed</Text>
        </Pressable>
      )}
      {studies?.length === 0 && <Text style={s.empty}>Studies keep lines, notes and arrows you want to come back to. They are saved on this device and sync with your other devices when you are signed in.</Text>}
      {studies?.map((st) => {
        const isOpen = open[st.id] ?? source.studyId === st.id;
        return (
          <View key={st.id} style={s.study}>
            <Pressable
              onPress={() => setOpen((o) => ({ ...o, [st.id]: !isOpen }))}
              onLongPress={() => studyMenu(st)}
              style={({ pressed }) => [s.studyRow, pressed && s.pressed]}
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              accessibilityHint="Hold for rename, export and delete"
            >
              <View style={[s.chev, isOpen && s.chevOpen]}>
                <Icon name="next" color={color.text3} size={16} />
              </View>
              <Text style={s.studyName} numberOfLines={1}>
                {st.name}
              </Text>
              {due.byStudy.has(st.id) && (
                <Text style={s.due} onPress={() => practiseDue(st.id)} accessibilityRole="button">
                  {due.byStudy.get(st.id)} due
                </Text>
              )}
              <Text style={s.count}>{st.chapters.length}</Text>
            </Pressable>
            {isOpen && (
              <View style={s.chapters}>
                {st.chapters.map((c) => {
                  const current = source.chapterId === c.id;
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => openChapter(st, c)}
                      onLongPress={() => chapterMenu(st, c)}
                      style={({ pressed }) => [s.chapter, current && s.chapterOn, pressed && s.pressed]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: current }}
                      accessibilityHint="Hold to rename or delete"
                    >
                      <Text style={[s.chapterName, current && s.chapterNameOn]} numberOfLines={1}>
                        {c.name}
                      </Text>
                    </Pressable>
                  );
                })}
                <View style={s.actions}>
                  <Action label="Add this board" onPress={() => void addCurrentAsChapter(st)} />
                  <Action
                    label="Empty chapter"
                    onPress={() =>
                      void addChapter(st.id, { name: `Chapter ${st.chapters.length + 1}`, pgn: treeToPgn(createTree()), orientation: 'white' }).then((c) =>
                        openChapter({ ...st, chapters: [...st.chapters, c] }, c),
                      )
                    }
                  />
                  <Action label="Export" onPress={() => exportStudy(st)} />
                  <Action label="Delete" onPress={() => confirmDeleteStudy(st)} />
                </View>
              </View>
            )}
          </View>
        );
      })}
    </ScrollView>
  );
}

function Action({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button">
      <Text style={s.action}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  body: { ...oneColumn, paddingBottom: space(16) },
  pressed: { backgroundColor: color.surface },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), height: 52, paddingHorizontal: space(4), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  newText: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  empty: { fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2, padding: space(4) },
  study: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  studyRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), height: 56, paddingHorizontal: space(4) },
  chev: { width: 16 },
  chevOpen: { transform: [{ rotate: '90deg' }] },
  studyName: { flex: 1, fontFamily: font.serifMedium, fontSize: 19, color: color.text },
  due: { fontFamily: font.sansMedium, fontSize: 13, color: color.accentInk, paddingVertical: space(2), paddingHorizontal: space(1) },
  count: { fontFamily: font.mono, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  chapters: { paddingBottom: space(3) },
  chapter: { height: 44, justifyContent: 'center', paddingLeft: space(10), paddingRight: space(4), borderLeftWidth: 2, borderLeftColor: 'transparent' },
  chapterOn: { borderLeftColor: color.accent, backgroundColor: color.raised },
  chapterName: { fontFamily: font.sans, fontSize: 15, color: color.text2 },
  chapterNameOn: { color: color.text },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space(5), paddingLeft: space(10), paddingRight: space(4), paddingTop: space(3) },
  action: { fontFamily: font.sansMedium, fontSize: 14, color: color.text3 },
});
