import { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { buildGame, hashString, parsePgnGames } from '@margin/core/chess/pgn';
import type { AccuracyOutput, ClassifyOutput, ExplainOutput } from '@margin/core/pipeline/passes';
import fixture from '@margin/core/fixtures/chesscom-lowrated-5.json';
import { reviewGame } from './src/engine/review';
import { memoryUsageMb, reviewPoolSize } from './src/engine/native';

// Temporary spike screen: reviews a fixture game on the phone and logs a
// signature to compare with the desktop. Replaced by the real app.
export default function App() {
  const [lines, setLines] = useState<string[]>(['Starting']);
  useEffect(() => {
    const t0 = Date.now();
    const log = (l: string) => setLines((ls) => [...ls, l]);
    const parsed = parsePgnGames(fixture.pgn)[0]!;
    const { game, plies } = buildGame(parsed, { source: 'chesscom', pgn: fixture.pgn });
    log(`${game.white.name} – ${game.black.name}, ${plies.length} plies, ${reviewPoolSize()} engines`);
    let last = 0;
    reviewGame(game, plies, { preset: 'balanced', limits: { nodes: 1_000_000 }, multipv: 3, ratingAware: true }, {
      onEval: (done, total, nps) => {
        if (Date.now() - last < 2000 && done < total) return;
        last = Date.now();
        setLines((ls) => [...ls.slice(0, 2), `${done}/${total} positions, ${((nps ?? 0) / 1e6).toFixed(1)}M nodes/s, ${Math.round(memoryUsageMb())} MB`]);
      },
    })
      .then((res) => {
        const acc = res.outputs.accuracy as AccuracyOutput;
        const cls = res.outputs.classify as ClassifyOutput;
        const ex = res.outputs.explain as ExplainOutput;
        const signature = { accuracy: [acc.white, acc.black], classes: cls.moves.map((m) => m.cls), explanations: ex.text };
        console.log('[parity] ' + JSON.stringify(signature));
        log(`Done in ${((Date.now() - t0) / 1000).toFixed(0)} s. Accuracy ${acc.white?.toFixed(1)} / ${acc.black?.toFixed(1)}`);
        log(`Signature ${hashString(JSON.stringify(signature))}`);
        log(cls.moves.map((m, i) => `${plies[i]!.san}:${m.cls}`).join(' '));
      })
      .catch((e: Error) => log(`Failed: ${e.message}`));
  }, []);
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.body}>
      <Text style={styles.title}>Margin</Text>
      {lines.map((l, i) => (
        <Text key={i} style={styles.line}>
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
