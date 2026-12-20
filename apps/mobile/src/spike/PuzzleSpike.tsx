import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { Puzzle } from '@margin/core/trainer/puzzles';
import { Board, STUDY_BOARD, type Key } from '../board';
import { getPuzzleBank } from '../data/puzzles';
import { color, font, space } from '../design/tokens';

// Temporary: proves the bundled 1.1M-puzzle bank opens in place and answers quickly.
export function PuzzleSpike() {
  const { width } = useWindowDimensions();
  const [lines, setLines] = useState<string[]>(['Opening the bank']);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);

  const next = useCallback(async () => {
    const bank = await getPuzzleBank();
    const t0 = performance.now();
    const p = await bank.next({ themes: ['fork'], minRating: 1400, maxRating: 1600, exclude: puzzle ? [puzzle.id] : [] });
    const t1 = performance.now();
    setPuzzle(p);
    setLines((ls) => [...ls.slice(0, 3), `next(fork, 1400–1600): ${p?.id} rated ${p?.rating} in ${(t1 - t0).toFixed(0)} ms`]);
  }, [puzzle]);

  useEffect(() => {
    void (async () => {
      try {
        const t0 = performance.now();
        const bank = await getPuzzleBank();
        const info = await bank.info();
        const t1 = performance.now();
        const count = await bank.count({ themes: ['fork', 'pin'], minRating: 1400, maxRating: 1600 });
        const t2 = performance.now();
        setLines([
          `${info.count.toLocaleString('en-US')} puzzles, ${info.minRating}–${info.maxRating}, ${info.themes.length} themes (${(t1 - t0).toFixed(0)} ms)`,
          `fork + pin, 1400–1600: ${count.toLocaleString('en-US')} (${(t2 - t1).toFixed(0)} ms)`,
          ' ',
        ]);
        await next();
      } catch (e) {
        setLines([`Failed: ${(e as Error).message}`]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fen = puzzle?.fen ?? '8/8/8/8/8/8/8/8 w - - 0 1';
  const first = puzzle?.moves[0];
  return (
    <View style={s.root}>
      <View style={s.pad}>
        {lines.map((l, i) => (
          <Text key={i} style={s.line}>
            {l}
          </Text>
        ))}
      </View>
      <Board
        fen={fen}
        orientation={fen.split(' ')[1] === 'w' ? 'black' : 'white'}
        lastMove={first ? [first.slice(0, 2) as Key, first.slice(2, 4) as Key] : undefined}
        theme={STUDY_BOARD}
        pieceSet="margin"
        size={Math.min(width, 600)}
      />
      <View style={s.pad}>
        <Pressable testID="next-puzzle" onPress={() => void next()} style={({ pressed }) => [s.button, pressed && s.pressed]}>
          <Text style={s.buttonText}>Another fork</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, paddingTop: space(4), gap: space(4) },
  pad: { paddingHorizontal: space(4), gap: space(2) },
  line: { fontFamily: font.mono, fontSize: 12, lineHeight: 18, color: color.text2 },
  button: { height: 44, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: color.ruleStrong, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: 'rgba(231,229,223,0.06)' },
  buttonText: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
});
