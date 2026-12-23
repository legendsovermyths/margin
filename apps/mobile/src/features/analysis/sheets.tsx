import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import { HIGHLIGHTS, VIEW_GROUPS, type ViewFlag } from '@margin/app/analysis/viewOptions';
import { resetFolds } from '@margin/app/analysis/tools';
import { NAGS, isBookmarked, moveNumberOf, nodeAt } from '@margin/core/analysis/tree';
import { formatEval } from '@margin/core/maths/winprob';
import { Button, Choice, Rule, TextField } from '../../design/components';
import { Icon } from '../../design/icons';
import { color, font, radius, space } from '../../design/tokens';
import type { RootStackParams } from '../../navigation/types';
import { pieceCount, useExplorer, useMyGames, useTablebase } from './hooks';
import { numberedLine, parseLoadInput } from './logic';
import { EnginePanel, ExplorerPanel, TablebasePanel } from './panels';
import { useBoard, useBoardSheet, useLive, usePractice } from './store';
import { setView, useView } from './view';

// Sheets over the analysis board.

/** A move's symbols (!, ?, !? …) and its note; the note is saved when the sheet closes (as the desktop saves on blur). */
export function MoveNoteScreen({ route, navigation }: NativeStackScreenProps<RootStackParams, 'MoveNote'>) {
  useBoardSheet();
  const { path } = route.params;
  const [initial] = useState(() => {
    const { root } = useBoard.getState();
    const n = nodeAt(root, path);
    if (!n?.san) return { comment: '', label: '' };
    const { n: num, white } = moveNumberOf(n, root.fen);
    return { comment: n.comment ?? '', label: `${num}${white ? '.' : '…'} ${n.san}` };
  });
  const [text, setText] = useState(initial.comment);
  const latest = useRef(text);
  latest.current = text;

  useLayoutEffect(() => {
    navigation.setOptions({
      title: initial.label ? `Note on ${initial.label}` : 'Note',
      headerRight: () => (
        <Pressable onPress={() => navigation.goBack()} hitSlop={10} accessibilityRole="button" testID="note-done">
          <Text style={s.headerAction}>Done</Text>
        </Pressable>
      ),
    });
  }, [navigation, initial.label]);

  useEffect(
    () => () => {
      if (latest.current !== initial.comment) useBoard.getState().setComment(latest.current, path);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={s.root}>
      <View style={s.body}>
        <NagRow path={path} />
        <TextInput
          style={s.note}
          value={text}
          onChangeText={setText}
          placeholder={initial.label ? `Note on ${initial.label.split(' ').pop()}` : 'Note'}
          placeholderTextColor={color.text3}
          multiline
          autoFocus
          textAlignVertical="top"
          testID="note-input"
        />
        <Text style={s.hint}>Notes are saved with the move and exported in the PGN.</Text>
      </View>
    </KeyboardAvoidingView>
  );
}

function NagRow({ path }: { path: string[] }) {
  const nags = useBoard((st) => nodeAt(st.root, path)?.nags);
  useBoard((st) => st.version);
  const toggleNag = useBoard((st) => st.toggleNag);
  const node = useBoard((st) => nodeAt(st.root, path));
  const marked = !!node && isBookmarked(node);
  return (
    <View style={s.nags} accessibilityLabel="Move symbols">
      {NAGS.map((n) => {
        const on = !!nags?.includes(n.nag);
        return (
          <Pressable
            key={n.nag}
            onPress={() => toggleNag(n.nag, path)}
            style={({ pressed }) => [s.nag, on && s.nagOn, pressed && s.nagPressed]}
            accessibilityRole="button"
            accessibilityLabel={n.label}
            accessibilityState={{ selected: on }}
            testID={`nag-${n.nag}`}
          >
            <Text style={[s.nagText, on && s.nagTextOn]}>{n.symbol}</Text>
          </Pressable>
        );
      })}
      <Pressable
        onPress={() => useBoard.getState().toggleBookmark(path)}
        style={({ pressed }) => [s.nag, marked && s.nagOn, pressed && s.nagPressed]}
        accessibilityRole="button"
        accessibilityLabel="Bookmark"
        accessibilityState={{ selected: marked }}
        testID="bookmark"
      >
        <Icon name="bookmark" size={18} color={marked ? color.accentInk : color.text2} />
      </Pressable>
    </View>
  );
}

export type Panel = 'engine' | 'explorer' | 'tablebase';
let lastPanel: Panel = 'engine';

/**
 * Engine lines, the opening explorer and the tablebase in one sheet over the
 * board. At its small detent the board stays visible and playable above it, and
 * everything here follows the position as it changes.
 */
export function PanelsScreen({ route, navigation }: NativeStackScreenProps<RootStackParams, 'AnalysisPanels'>) {
  useBoardSheet();
  const fen = useBoard((st) => nodeAt(st.root, st.path)?.fen ?? st.root.fen);
  const ev = useLive((st) => (st.ev?.fen === fen ? st.ev : undefined));
  const threat = useLive((st) => st.threat);
  const practice = usePractice((st) => st.active);
  const view = useView();
  const [panel, setPanelState] = useState<Panel>(route.params?.panel ?? lastPanel);
  const setPanel = (p: Panel) => {
    lastPanel = p;
    setPanelState(p);
  };
  // Asked for again while open (the evaluation above the board, say): switch to it.
  const asked = route.params?.panel;
  useEffect(() => {
    if (!asked) return;
    lastPanel = asked;
    setPanelState(asked);
  }, [route.params, asked]);
  const tbRelevant = view.tablebase && pieceCount(fen) <= 7 && fen.split(' ')[2] === '-';
  const shown: Panel = panel === 'tablebase' && !tbRelevant ? 'engine' : panel;
  const explorer = useExplorer(fen, view.explorerDb, view.explorer && !view.myGames && !practice && shown === 'explorer');
  const mine = useMyGames(fen, view.myTime, view.explorer && view.myGames && !practice && shown === 'explorer');
  const tb = useTablebase(fen, tbRelevant && shown === 'tablebase');
  const threatInfo = view.threat
    ? { text: threat.line && threat.fen ? `${numberedLine(threat.fen, threat.line.pvUci, 4)} (${formatEval(threat.line)})` : undefined, unavailable: threat.unavailable }
    : undefined;
  const items: { id: Panel; label: string }[] = [
    { id: 'engine', label: 'Engine' },
    { id: 'explorer', label: 'Openings' },
    ...(tbRelevant ? [{ id: 'tablebase' as Panel, label: 'Tablebase' }] : []),
  ];
  return (
    // Exactly a header and a scroll view, as a native form sheet lays them out; the sheet's own background shows behind.
    <>
      <View style={s.sheetHead} collapsable={false} testID="panels">
        <Choice label="Panels" value={shown} onChange={setPanel} items={items} />
      </View>
      <ScrollView style={s.grow} contentContainerStyle={s.sheetBody}>
        {practice ? (
          <Text style={s.hidden}>{shown === 'engine' ? 'The engine' : shown === 'explorer' ? 'The openings panel' : 'The tablebase'} is hidden while you play</Text>
        ) : shown === 'engine' ? (
          <EnginePanel ev={ev} fen={fen} threat={threatInfo} />
        ) : shown === 'explorer' ? (
          <ExplorerPanel data={explorer} mine={mine} onOpenGame={(gameId, ply) => navigation.popTo('Tabs', { screen: 'Analysis', params: { gameId, ply } })} />
        ) : (
          tb !== undefined && <TablebasePanel data={tb} fen={fen} />
        )}
      </ScrollView>
    </>
  );
}

/** What the board shows; the same preferences as the desktop's View menu, synced. */
export function BoardViewScreen() {
  useBoardSheet();
  const v = useView();
  const set = (key: ViewFlag, on: boolean) => {
    if (key === 'foldLines') resetFolds();
    setView({ [key]: on });
  };
  return (
    <ScrollView style={s.root} contentContainerStyle={s.list}>
      {VIEW_GROUPS.map((g) => (
        <View key={g.title} style={s.group}>
          <Text style={s.groupTitle} accessibilityRole="header">
            {g.title}
          </Text>
          {g.options.map((t, i) => (
            <View key={t.key}>
              {i > 0 && <Rule />}
              <Pressable style={s.switchRow} onPress={() => set(t.key, !v[t.key])} accessibilityRole="switch" accessibilityState={{ checked: v[t.key] }} testID={`view-${t.key}`}>
                <View style={s.grow}>
                  <Text style={s.label}>{t.label}</Text>
                  {t.hint ? <Text style={s.hint}>{t.hint}</Text> : null}
                </View>
                <Switch value={v[t.key]} onValueChange={(on) => set(t.key, on)} trackColor={{ true: color.text2, false: color.raised }} thumbColor={color.text} accessibilityLabel={t.label} />
              </Pressable>
            </View>
          ))}
          {g.title === 'Look closer' && (
            <>
              <Rule />
              <View style={s.highlight}>
                <Text style={s.label}>Highlight</Text>
                <Choice label="Highlight" value={v.highlight} items={HIGHLIGHTS} onChange={(highlight) => setView({ highlight })} />
              </View>
            </>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

/** Paste a FEN or a PGN with variations and notes. */
export function LoadPositionScreen({ navigation }: NativeStackScreenProps<RootStackParams, 'LoadPosition'>) {
  useBoardSheet();
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const submit = () => {
    const r = parseLoadInput(text);
    if (r.kind === 'error') {
      setError(r.message);
      return;
    }
    usePractice.getState().set({ active: false });
    const { load } = useBoard.getState();
    if (r.kind === 'fen') load(r.root, { source: { kind: 'scratch' } });
    else load(r.root, { headers: r.headers, source: { kind: 'scratch', title: r.title }, path: [] });
    navigation.goBack();
  };
  return (
    <KeyboardAvoidingView behavior="padding" style={s.root}>
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        <TextField
          mono
          multiline
          value={text}
          onChangeText={(t) => {
            setText(t);
            setError(undefined);
          }}
          placeholder={'Paste a FEN, for example\nr1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3\n\nor a PGN with variations and comments.'}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          style={s.pgn}
          textAlignVertical="top"
          testID="load-input"
        />
        <Text style={[s.hint, error && s.error]}>{error ?? 'PGN variations, comments, symbols and drawn arrows are kept.'}</Text>
        <View style={s.actions}>
          <Button
            label="Paste"
            onPress={() =>
              void Clipboard.getStringAsync().then((t) => {
                setText(t);
                setError(undefined);
              })
            }
            testID="load-paste"
          />
          <View style={s.grow} />
          <Button label="Cancel" variant="quiet" onPress={() => navigation.goBack()} />
          <Button label="Load" variant="primary" disabled={!text.trim()} onPress={submit} testID="load-submit" />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  sheetHead: { paddingHorizontal: space(4), paddingTop: space(6), paddingBottom: space(1), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  sheetBody: { paddingBottom: space(8) },
  hidden: { fontFamily: font.sans, fontSize: 14, color: color.text3, padding: space(4) },
  nags: { flexDirection: 'row', gap: space(1) },
  nag: { minWidth: 44, height: 44, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: 'transparent' },
  nagOn: { borderColor: color.ruleStrong, backgroundColor: color.raised },
  nagPressed: { backgroundColor: color.surface },
  nagText: { fontFamily: font.mono, fontSize: 16, color: color.text2 },
  nagTextOn: { color: color.text },
  grow: { flex: 1 },
  body: { padding: space(4), gap: space(3) },
  list: { paddingHorizontal: space(4), paddingTop: space(2), paddingBottom: space(8) },
  group: { paddingTop: space(4) },
  groupTitle: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  highlight: { gap: space(2), paddingVertical: space(3) },
  headerAction: { fontFamily: font.sansMedium, fontSize: 16, color: color.text },
  note: {
    minHeight: 160,
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.ruleStrong,
    backgroundColor: color.surface,
    padding: space(3),
    color: color.text,
    fontFamily: font.sans,
    fontSize: 16,
    lineHeight: 22,
  },
  pgn: { height: 220, paddingTop: space(3), fontSize: 13, lineHeight: 19 },
  hint: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: color.text3 },
  error: { color: color.accentInk },
  label: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(3) },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
});
