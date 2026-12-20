import { StatusBar } from 'expo-status-bar';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { buildGame, parsePgnGames } from '@margin/core/chess/pgn';
import { detectOpening } from '@margin/core/openings/book';
import { dividePhases } from '@margin/core/phase/divider';
import { curveForRating, winPctFromCp } from '@margin/core/maths/winprob';
import { packJson, unpackJson } from '@margin/core/sync/records';
import fixture from '@margin/core/fixtures/chesscom-game.json';

// Temporary: proves @margin/core runs on Hermes. Replaced by the real app.
function coreReport(): string[] {
  const parsed = parsePgnGames(fixture.pgn)[0]!;
  const { game, plies } = buildGame(parsed, { source: 'pgn', pgn: fixture.pgn, myUsername: 'MagnusCarlsen' });
  const opening = detectOpening(plies.map((p) => p.fenKeyAfter));
  const phases = dividePhases([plies[0]!.fenBefore, ...plies.map((p) => p.fenAfter)]);
  return [
    `${game.white.name} – ${game.black.name}, ${game.result}`,
    `${plies.length} plies, last ${plies.at(-1)!.san}`,
    `Opening: ${opening.opening?.name ?? "none"}`,
    `Middlegame from ply ${phases.middlegameStart ?? '–'}, endgame from ply ${phases.endgameStart ?? '–'}`,
    `Win% at +100 cp: ${winPctFromCp(100).toFixed(1)} (Lichess), ${winPctFromCp(100, curveForRating(800)).toFixed(1)} (800 curve)`,
  ];
}

export default function App() {
  const lines = (() => {
    try {
      return coreReport();
    } catch (e) {
      return [`Core failed: ${(e as Error).message}`];
    }
  })();
  void packJson({ ok: true }).then(unpackJson).then((v) => console.log('[smoke] pack round trip', JSON.stringify(v)));
  console.log('[smoke]', JSON.stringify(lines));
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.body}>
      <Text style={styles.title}>Margin</Text>
      {lines.map((l) => (
        <Text key={l} style={styles.line}>
          {l}
        </Text>
      ))}
      <StatusBar style="light" />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#15161A' },
  body: { padding: 24, paddingTop: 96, gap: 8 },
  title: { color: '#E8E6E1', fontSize: 28, marginBottom: 16 },
  line: { color: '#A9A6A0', fontSize: 15, fontVariant: ['tabular-nums'] },
});
