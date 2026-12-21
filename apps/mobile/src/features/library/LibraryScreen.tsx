import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { Game, TimeClass } from '@margin/core/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import { OUTCOME_LABEL, capitalise, formatDate, formatPct, formatTc, outcomeFor } from '@margin/app/lib/format';
import { useStoreQuery } from '../../data/hooks';
import { useAnalysis } from '../../analysis/manager';
import { Button, Choice, Empty, TextField } from '../../design/components';
import { Icon } from '../../design/icons';
import { color, font, space } from '../../design/tokens';
import type { RootStackParams } from '../../navigation/types';

type TimeFilter = 'all' | TimeClass;
const ROW_H = 64;

export function LibraryScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const games = useStoreQuery((s) => s.allGames(), [], ['games']);
  const summaries = useStoreQuery(async (s) => new Map((await s.summaries()).map((x) => [x.gameId, x])), [], ['game_summary']);
  const [time, setTime] = useState<TimeFilter>('all');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const enqueue = useAnalysis((s) => s.enqueue);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (games ?? []).filter((g) => {
      if (time !== 'all' && g.timeClass !== time && !(time === 'classical' && g.timeClass === 'daily')) return false;
      if (q) {
        const s = summaries?.get(g.id);
        if (!`${g.white.name} ${g.black.name} ${s?.opening ?? ''} ${s?.eco ?? ''}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [games, summaries, time, query]);
  const unreviewed = filtered.filter((g) => !g.analysedAt);

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={s.head}>
        <View style={s.titleRow}>
          <Text style={s.title}>Games</Text>
          <View style={s.headActions}>
            <Pressable accessibilityLabel="Search" hitSlop={10} onPress={() => setSearching((v) => !v)}>
              <Icon name="search" color={searching ? color.text : color.text2} />
            </Pressable>
            <Pressable accessibilityLabel="Import games" testID="open-import" hitSlop={10} onPress={() => nav.navigate('Import')}>
              <Icon name="plus" color={color.text2} size={22} />
            </Pressable>
          </View>
        </View>
        {searching && <TextField placeholder="Opponent or opening" value={query} onChangeText={setQuery} autoFocus autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" />}
        <Choice
          label="Time control"
          value={time}
          onChange={setTime}
          items={[
            { id: 'all', label: 'All' },
            { id: 'bullet', label: 'Bullet' },
            { id: 'blitz', label: 'Blitz' },
            { id: 'rapid', label: 'Rapid' },
            { id: 'classical', label: 'Slow' },
          ]}
        />
        <AnalysisLine unreviewed={unreviewed} onReviewAll={() => enqueue(unreviewed.map((g) => g.id))} />
      </View>
      {games && games.length === 0 ? (
        <Empty title="No games yet">
          Import your games with your chess.com username, or paste PGN. Margin reviews each game with Stockfish on this phone.
        </Empty>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(g) => g.id}
          renderItem={({ item }) => <GameRow game={item} summary={summaries?.get(item.id)} onPress={() => nav.navigate(item.analysedAt ? 'Summary' : 'Review', { gameId: item.id })} />}
          getItemLayout={(_, i) => ({ length: ROW_H, offset: ROW_H * i, index: i })}
          ItemSeparatorComponent={() => <View style={s.sep} />}
          contentInsetAdjustmentBehavior="automatic"
        />
      )}
    </SafeAreaView>
  );
}

function AnalysisLine({ unreviewed, onReviewAll }: { unreviewed: Game[]; onReviewAll(): void }) {
  const { currentId, queue, evals, cancel } = useAnalysis();
  if (currentId) {
    const pct = evals.total ? Math.round((evals.done / evals.total) * 100) : 0;
    return (
      <View style={s.analysisRow}>
        <Text style={s.analysisText}>
          Reviewing · {pct}%{queue.length ? ` · ${queue.length} waiting` : ''}
        </Text>
        <Button label="Stop" variant="quiet" onPress={() => cancel()} />
      </View>
    );
  }
  if (!unreviewed.length) return null;
  return (
    <View style={s.analysisRow}>
      <Text style={s.analysisText}>
        {unreviewed.length} {unreviewed.length === 1 ? 'game' : 'games'} not reviewed
      </Text>
      <Button label={`Review ${unreviewed.length === 1 ? 'it' : 'all'}`} variant="quiet" onPress={onReviewAll} />
    </View>
  );
}

function GameRow({ game, summary, onPress }: { game: Game; summary?: GameSummary; onPress(): void }) {
  const current = useAnalysis((s) => s.currentId === game.id);
  const queued = useAnalysis((s) => s.queue.includes(game.id));
  const failed = useAnalysis((s) => s.errors[game.id]);
  const me = game.myColor;
  const opp = me ? (me === 'w' ? game.black : game.white) : undefined;
  const outcome = outcomeFor(game, me);
  const acc = me ? summary?.accuracy[me] : undefined;
  const status = current ? 'Reviewing' : queued ? 'Queued' : failed ? 'Failed' : !game.analysedAt ? 'Not reviewed' : undefined;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && s.rowPressed]} accessibilityRole="button">
      <View style={s.rowMain}>
        <Text style={s.rowTitle} numberOfLines={1}>
          {opp ? (
            <>
              {opp.name}
              {opp.rating ? <Text style={s.rating}> {opp.rating}</Text> : null}
            </>
          ) : (
            `${game.white.name} – ${game.black.name}`
          )}
        </Text>
        <Text style={s.rowMeta} numberOfLines={1}>
          {formatDate(game.playedAt)}
          {game.timeClass !== 'unknown' ? ` · ${capitalise(game.timeClass)} ${formatTc(game.timeControl)}` : ''}
          {summary?.opening ? ` · ${summary.opening}` : ''}
        </Text>
      </View>
      <View style={s.rowSide}>
        <Text style={[s.outcome, outcome === 'win' ? s.win : outcome === 'loss' ? s.loss : s.draw]}>{me ? OUTCOME_LABEL[outcome] : game.result}</Text>
        <Text style={[s.acc, status === 'Failed' && s.failed]}>{status ?? (acc !== undefined ? formatPct(acc) : summary ? `${formatPct(summary.accuracy.w)} / ${formatPct(summary.accuracy.b)}` : '')}</Text>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  head: { paddingHorizontal: space(4), paddingTop: space(2), paddingBottom: space(3), gap: space(3), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: font.serifMedium, fontSize: 30, color: color.text },
  headActions: { flexDirection: 'row', gap: space(5), alignItems: 'center' },
  analysisRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 32 },
  analysisText: { fontFamily: font.sans, fontSize: 14, color: color.text2, fontVariant: ['tabular-nums'] },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: color.rule, marginLeft: space(4) },
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(4), gap: space(3) },
  rowPressed: { backgroundColor: color.surface },
  rowMain: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: font.sansMedium, fontSize: 16, color: color.text },
  rating: { fontFamily: font.mono, fontSize: 13, color: color.text3 },
  rowMeta: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  rowSide: { alignItems: 'flex-end', gap: 2, minWidth: 72 },
  outcome: { fontFamily: font.sansMedium, fontSize: 14 },
  win: { color: color.text },
  loss: { color: color.text2 },
  draw: { color: color.text3 },
  acc: { fontFamily: font.mono, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  failed: { color: color.accentInk },
});
