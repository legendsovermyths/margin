import { useLayoutEffect, useMemo, useState } from 'react';
import { PixelRatio, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Canvas, Picture, createPicture } from '@shopify/react-native-skia';
import { createTree, nodeAt } from '@margin/core/analysis/tree';
import { INITIAL_FEN } from '@margin/core/chess/position';
import { Board, type Key } from '../../board';
import { drawPiece } from '../../board/draw';
import { parsePlacement, type Placement } from '../../board/fen';
import { keyToSquare, pointToSquare } from '../../board/geometry';
import { getPieceSheet, pieceIndex, sheetCellPx } from '../../board/pieceSheet';
import type { PieceCode, PieceSetId } from '../../board/types';
import { Button, Choice, TextField } from '../../design/components';
import { oneColumn } from '../../design/Page';
import { color, font, space } from '../../design/tokens';
import { useBoardLook } from '../../data/appearance';
import type { RootStackParams } from '../../navigation/types';
import { EMPTY_BOARD, boardFen, editorFen, freeDests, movePiece, normalise, readFenInput, setSquare, toggleCastling, validate } from './editor';
import { useBoard, usePractice } from './store';

const ROLES = ['K', 'Q', 'R', 'B', 'N', 'P'] as const;
const ROLE_NAME: Record<(typeof ROLES)[number], string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
const CASTLING = [
  ['K', 'White O-O'],
  ['Q', 'White O-O-O'],
  ['k', 'Black O-O'],
  ['q', 'Black O-O-O'],
] as const;

type Tool = PieceCode | 'trash' | null;

function PieceGlyph({ code, size, pieceSet }: { code: PieceCode; size: number; pieceSet: PieceSetId }) {
  const picture = useMemo(() => {
    const sheet = getPieceSheet(pieceSet, sheetCellPx(size, PixelRatio.get()));
    return createPicture((c) => drawPiece(c, sheet.image, sheet.cell, pieceIndex(code), 0, 0, size, 1), { width: size, height: size });
  }, [code, size, pieceSet]);
  return (
    <Canvas style={{ width: size, height: size }} pointerEvents="none">
      <Picture picture={picture} />
    </Canvas>
  );
}

/** Set up any position: pick pieces and tap squares, drag pieces around, choose the side to move and castling rights. */
export function BoardEditorScreen({ navigation }: NativeStackScreenProps<RootStackParams, 'BoardEditor'>) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const look = useBoardLook();
  const orientation = useBoard((st) => st.orientation);
  const [initialFen] = useState(() => {
    const st = useBoard.getState();
    return (nodeAt(st.root, st.path) ?? st.root).fen;
  });
  const parts = initialFen.split(' ');
  const [placement, setPlacement] = useState<Placement>(() => parsePlacement(initialFen));
  const [turn, setTurn] = useState<'w' | 'b'>(parts[1] === 'b' ? 'b' : 'w');
  const [castling, setCastling] = useState(parts[2] && parts[2] !== '-' ? parts[2] : '');
  const [tool, setTool] = useState<Tool>(null);
  const [fenText, setFenText] = useState<string>();

  const board = boardFen(placement);
  const fullFen = editorFen(board, turn, castling);
  const error = validate(fullFen);

  const done = () => {
    usePractice.getState().set({ active: false });
    useBoard.getState().load(createTree(normalise(fullFen)), { source: { kind: 'scratch' } });
    navigation.goBack();
  };

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable onPress={done} disabled={!!error} hitSlop={10} accessibilityRole="button" accessibilityState={{ disabled: !!error }} testID="editor-done">
          <Text style={[s.headerAction, !!error && s.disabled]}>Analyse</Text>
        </Pressable>
      ),
    });
  });

  // On its side an iPad has no room under the board, so the controls go next to it.
  const beside = width >= 900 && width > height;
  const size = Math.min(width, 560, beside ? height - insets.top - insets.bottom - 200 : Infinity);
  const cell = Math.min(52, Math.floor((size - space(8)) / 6));
  const movable = useMemo(
    () =>
      tool === null
        ? { color: 'both' as const, dests: freeDests(placement) as Map<Key, Key[]>, onMove: (from: Key, to: Key) => setPlacement((p) => movePiece(p, keyToSquare(from), keyToSquare(to))) }
        : undefined,
    [tool, placement],
  );

  const tapSquare = (e: GestureResponderEvent) => {
    const sq = pointToSquare(e.nativeEvent.locationX, e.nativeEvent.locationY, orientation === 'white', size);
    if (sq < 0 || tool === null) return;
    setPlacement((p) => setSquare(p, sq, tool === 'trash' ? null : tool));
  };

  const palette = (side: 'w' | 'b') => (
    <View style={s.palette}>
      {ROLES.map((r) => {
        const code = `${side}${r}` as PieceCode;
        const on = tool === code;
        return (
          <Pressable
            key={code}
            onPress={() => setTool(on ? null : code)}
            style={[s.piece, { width: cell + 8, height: cell + 8 }, on && s.pieceOn]}
            accessibilityRole="button"
            accessibilityLabel={`${side === 'w' ? 'White' : 'Black'} ${ROLE_NAME[r]}`}
            accessibilityState={{ selected: on }}
            testID={`palette-${code}`}
          >
            <PieceGlyph code={code} size={cell} pieceSet={look.pieceSet} />
          </Pressable>
        );
      })}
    </View>
  );

  const top = orientation === 'white' ? 'b' : 'w';
  return (
    <View style={[s.root, beside && s.beside]}>
      <View style={[s.center, beside && s.boardSide]}>
        {palette(top)}
        <View style={{ width: size, height: size }}>
          <Board fen={fullFen} orientation={orientation} movable={movable} drawing={false} theme={look.theme} pieceSet={look.pieceSet} size={size} animationDuration={120} />
          {tool !== null && <Pressable style={StyleSheet.absoluteFill} onPress={tapSquare} accessibilityLabel={tool === 'trash' ? 'Remove a piece' : 'Place the piece'} testID="editor-squares" />}
        </View>
        {palette(top === 'w' ? 'b' : 'w')}
      </View>
      <ScrollView style={[s.scroll, beside && s.scrollBeside]} contentContainerStyle={[s.body, { paddingBottom: insets.bottom + space(6) }]} keyboardShouldPersistTaps="handled">
        <Text style={s.help}>Pick a piece above or below the board and tap squares to place it. Drag pieces on the board to move them; the eraser removes them.</Text>
        <Choice
          label="Tool"
          value={tool === null ? 'move' : tool === 'trash' ? 'erase' : 'place'}
          onChange={(v) => setTool(v === 'erase' ? 'trash' : null)}
          items={[
            { id: 'move', label: 'Move pieces' },
            { id: 'erase', label: 'Eraser' },
          ]}
        />
        <View style={s.row}>
          <Button label="Starting position" onPress={() => (setPlacement(parsePlacement(INITIAL_FEN)), setTurn('w'), setCastling('KQkq'))} />
          <Button label="Clear board" onPress={() => setPlacement(parsePlacement(EMPTY_BOARD))} />
        </View>
        <View style={s.field}>
          <Text style={s.label}>Side to move</Text>
          <Choice
            label="Side to move"
            value={turn}
            onChange={setTurn}
            items={[
              { id: 'w', label: 'White' },
              { id: 'b', label: 'Black' },
            ]}
          />
        </View>
        <View style={s.field}>
          <Text style={s.label}>Castling</Text>
          <View style={s.toggles}>
            {CASTLING.map(([c, label]) => {
              const on = castling.includes(c);
              return (
                <Pressable key={c} onPress={() => setCastling((x) => toggleCastling(x, c))} hitSlop={6} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={[s.toggle, on && s.toggleOn]}>
                  <Text style={[s.toggleText, on && s.toggleTextOn]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={s.field}>
          <Text style={s.label}>FEN</Text>
          <TextField
            mono
            value={fenText ?? fullFen}
            onFocus={() => setFenText(fullFen)}
            onBlur={() => setFenText(undefined)}
            onChangeText={(t) => {
              setFenText(t);
              const f = readFenInput(t);
              if (f.board) setPlacement(parsePlacement(f.board));
              if (f.turn) setTurn(f.turn);
              if (f.castling !== undefined) setCastling(f.castling);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            style={s.fen}
            testID="editor-fen"
          />
        </View>
        {error && <Text style={s.error}>{error}</Text>}
        <View style={s.row}>
          <Button label="Cancel" variant="quiet" onPress={() => navigation.goBack()} />
          <Button label="Analyse this position" variant="primary" disabled={!!error} onPress={done} testID="editor-analyse" />
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  center: { alignItems: 'center' },
  scroll: { flex: 1, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule },
  beside: { flexDirection: 'row', justifyContent: 'center' },
  boardSide: { paddingHorizontal: space(6) },
  scrollBeside: { maxWidth: 480, borderTopWidth: 0 },
  body: { ...oneColumn, padding: space(4), gap: space(4) },
  headerAction: { fontFamily: font.sansMedium, fontSize: 16, color: color.text },
  disabled: { color: color.text3 },
  palette: { flexDirection: 'row', justifyContent: 'center', gap: space(1), paddingVertical: space(1) },
  piece: { alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: 'transparent' },
  pieceOn: { backgroundColor: color.raised, borderColor: color.accent },
  help: { fontFamily: font.sans, fontSize: 13, lineHeight: 19, color: color.text3 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2) },
  field: { gap: space(2) },
  label: { fontFamily: font.sansMedium, fontSize: 14, color: color.text2 },
  toggles: { flexDirection: 'row', flexWrap: 'wrap', gap: space(4) },
  toggle: { paddingVertical: space(1), borderBottomWidth: 1, borderBottomColor: 'transparent' },
  toggleOn: { borderBottomColor: color.text },
  toggleText: { fontFamily: font.sansMedium, fontSize: 14, color: color.text3 },
  toggleTextOn: { color: color.text },
  fen: { fontSize: 13 },
  error: { fontFamily: font.sans, fontSize: 14, color: color.accentInk },
});
