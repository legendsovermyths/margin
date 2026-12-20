import { useEffect, useMemo, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { IBMPlexMono_500Medium } from '@expo-google-fonts/ibm-plex-mono/500Medium';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { buildGame, hashString, parsePgnGames } from '@margin/core/chess/pgn';
import type { AccuracyOutput, ClassifyOutput, EngineOutput, ExplainOutput } from '@margin/core/pipeline/passes';
import type { MoveClass } from '@margin/core/types';
import fixture from '@margin/core/fixtures/chesscom-lowrated-5.json';
import { Board, DrawToolbar, STUDY_BOARD, type Key, type Shape, type UserBrush } from './src/board';
import { reviewGame } from './src/engine/review';
import { memoryUsageMb, reviewPoolSize } from './src/engine/native';

// Temporary spike screen: reviews a fixture game on the phone, shows the
// signature to compare with the desktop, then lets you step through it on the
// board. Replaced by the real Review screen.

const CLASS_COLOR: Record<MoveClass, string> = {
  brilliant: '#1BACA6', great: '#5B8BB8', best: '#7FA650', excellent: '#9AA67A', good: '#8F8B82', book: '#A88B67',
  inaccuracy: '#E3B341', mistake: '#E58F2A', miss: '#C86B6B', blunder: '#CA3431', forced: '#77746D',
};

const parsed = parsePgnGames(fixture.pgn)[0]!;
const { game, plies } = buildGame(parsed, { source: 'chesscom', pgn: fixture.pgn });

interface Reviewed {
  classes: MoveClass[];
  text: string[];
  evals: EngineOutput['evals'];
  accuracy: [number | undefined, number | undefined];
  signature: string;
  seconds: number;
}

export default function App() {
  const [fonts] = useFonts({ IBMPlexMono_500Medium });
  const { width } = useWindowDimensions();
  const [status, setStatus] = useState('Starting');
  const [review, setReview] = useState<Reviewed | null>(null);
  const [at, setAt] = useState(0);
  const [pencil, setPencil] = useState(false);
  const [brush, setBrush] = useState<UserBrush>('green');
  const [drawn, setDrawn] = useState<Shape[] | undefined>(undefined);

  useEffect(() => {
    const t0 = Date.now();
    let last = 0;
    reviewGame(game, plies, { preset: 'balanced', limits: { nodes: 1_000_000 }, multipv: 3, ratingAware: true }, {
      onEval: (done, total, nps) => {
        if (Date.now() - last < 500 && done < total) return;
        last = Date.now();
        setStatus(`${reviewPoolSize()} engines · ${done}/${total} positions · ${((nps ?? 0) / 1e6).toFixed(1)}M nodes/s · ${Math.round(memoryUsageMb())} MB`);
      },
    })
      .then((res) => {
        const acc = res.outputs.accuracy as AccuracyOutput;
        const cls = res.outputs.classify as ClassifyOutput;
        const ex = res.outputs.explain as ExplainOutput;
        const signature = { accuracy: [acc.white, acc.black], classes: cls.moves.map((m) => m.cls), explanations: ex.text };
        setReview({
          classes: signature.classes,
          text: ex.text,
          evals: (res.outputs.engine as EngineOutput).evals,
          accuracy: [acc.white, acc.black],
          signature: hashString(JSON.stringify(signature)),
          seconds: (Date.now() - t0) / 1000,
        });
      })
      .catch((e: Error) => setStatus(`Failed: ${e.message}`));
  }, []);

  const size = Math.min(width, 600);
  const ply = at > 0 ? plies[at - 1] : undefined;
  const fen = ply ? ply.fenAfter : plies[0]!.fenBefore;
  const shapes = useMemo<Shape[]>(() => {
    if (!review || !ply) return [];
    const best = review.evals[at - 1]?.lines[0]?.pvUci[0];
    if (!best || best === ply.uci) return [];
    return [{ orig: best.slice(0, 2) as Key, dest: best.slice(2, 4) as Key, brush: 'best' }];
  }, [review, ply, at]);

  const go = (i: number) => {
    setAt(Math.max(0, Math.min(plies.length, i)));
    setDrawn(undefined);
  };

  return (
    <GestureHandlerRootView style={styles.root}>
      <StatusBar style="light" />
      {/* Not a ScrollView: a vertical scroll would take vertical drags away from the board. */}
      <View style={styles.body}>
        <View style={styles.pad}>
          <Text style={styles.players}>
            {game.white.name} <Text style={styles.muted}>{game.white.rating}</Text> – {game.black.name} <Text style={styles.muted}>{game.black.rating}</Text>
          </Text>
          <Text style={styles.meta}>
            {review
              ? `Reviewed in ${review.seconds.toFixed(0)} s · accuracy ${review.accuracy[0]?.toFixed(1)} / ${review.accuracy[1]?.toFixed(1)} · signature ${review.signature}`
              : status}
          </Text>
        </View>
        {fonts && (
          <Board
            fen={fen}
            orientation="white"
            lastMove={ply ? [ply.uci.slice(0, 2) as Key, ply.uci.slice(2, 4) as Key] : undefined}
            check={ply?.isCheck}
            shapes={shapes}
            userShapes={drawn}
            onUserShapes={setDrawn}
            pencil={pencil}
            pencilBrush={brush}
            theme={STUDY_BOARD}
            pieceSet="margin"
            size={size}
          />
        )}
        <View style={styles.pad}>
          <View style={styles.row}>
            <DrawToolbar pencil={pencil} onPencil={setPencil} brush={brush} onBrush={setBrush} onClear={() => setDrawn([])} canClear={!!drawn?.length} />
          </View>
          {ply && review ? (
            <View style={styles.move}>
              <Text style={styles.san}>
                {ply.moveNumber}
                {ply.color === 'w' ? '. ' : '... '}
                {ply.san} <Text style={{ color: CLASS_COLOR[review.classes[at - 1]!] }}>{review.classes[at - 1]}</Text>
              </Text>
              <Text style={styles.text}>{review.text[at - 1]}</Text>
            </View>
          ) : (
            <Text style={styles.text}>{review ? 'Starting position' : ' '}</Text>
          )}
          <View style={styles.row}>
            <Step label="Start" onPress={() => go(0)} />
            <Step label="Back" onPress={() => go(at - 1)} />
            <Step label="Next" onPress={() => go(at + 1)} />
            <Step label="End" onPress={() => go(plies.length)} />
          </View>
        </View>
      </View>
    </GestureHandlerRootView>
  );
}

function Step({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.step, pressed && styles.pressed]} accessibilityRole="button" testID={`step-${label}`}>
      <Text style={styles.stepText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#15161A' },
  body: { paddingTop: 64, paddingBottom: 40, gap: 16 },
  pad: { paddingHorizontal: 16, gap: 12 },
  players: { color: '#E7E5DF', fontSize: 17 },
  muted: { color: '#85827B' },
  meta: { color: '#85827B', fontSize: 13, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  move: { gap: 4 },
  san: { color: '#E7E5DF', fontSize: 17, fontVariant: ['tabular-nums'] },
  text: { color: '#A9A69E', fontSize: 15, lineHeight: 22, minHeight: 66 },
  step: { flex: 1, height: 40, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(231,229,223,0.14)', alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: 'rgba(231,229,223,0.06)' },
  stepText: { color: '#E7E5DF', fontSize: 15 },
});
