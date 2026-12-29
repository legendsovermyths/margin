import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { Game, MoveClass, TimeClass } from '@margin/core/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import { OUTCOME_LABEL, capitalise, formatDate, formatPct, formatTc, outcomeFor } from '@margin/app/lib/format';
import { useStoreQuery } from '../../data/hooks';
import { getStore } from '../../data/store';
import { useSettings } from '../../data/settings';
import { useBoardLook } from '../../data/appearance';
import { Board } from '../../board';
import { ClassGlyph } from '../review/ClassGlyph';
import { resultDetail, resultHeadline } from '@margin/app/lib/result';
import { timeControlLabel } from '../review/logic';
import { importChessCom } from './importer';
import { useAnalysis } from '../../analysis/manager';
import { FreshCard } from '../you/FreshCard';
import { Button, Choice, Empty, TextField } from '../../design/components';
import { usePage } from '../../design/Page';
import { Icon } from '../../design/icons';
import { color, font, radius, space } from '../../design/tokens';
import type { RootStackParams } from '../../navigation/types';

type TimeFilter = 'all' | TimeClass;
const ROW_H = 64;
const LIST_MAX = 760;

const ERRORS: MoveClass[] = ['blunder', 'mistake', 'miss', 'inaccuracy'];
const FETCHED_KEY = 'library.fetchedAt';
/** chess.com can list a game some minutes after it ended. */
const LATE = 60 * 60_000;
/** Games a refresh reviews at most, the newest first. */
const MOST = 20;

/**
 * Games: your latest game first, with its final position, what happened and
 * one tap to review it or retry its mistakes; the rest as quiet rows. Pull to
 * fetch new chess.com games for your saved username; new ones are reviewed
 * in the background.
 */
export function LibraryScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const { top } = usePage();
  const games = useStoreQuery((s) => s.allGames(), [], ['games']);
  const summaries = useStoreQuery(async (s) => new Map((await s.summaries()).map((x) => [x.gameId, x])), [], ['game_summary']);
  const fetchedAt = useStoreQuery((s) => s.getMeta<number>(FETCHED_KEY), [], ['meta']);
  const username = useSettings((s) => s.values.chesscomUsername as string | undefined);
  const [time, setTime] = useState<TimeFilter>('all');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [problem, setProblem] = useState<string>();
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
  const filtering = searching && (query.trim() !== '' || time !== 'all');
  const latest = !filtering ? filtered[0] : undefined;
  const rest = latest ? filtered.slice(1) : filtered;

  const open = useCallback((g: Game) => nav.navigate(g.analysedAt ? 'Summary' : 'Review', { gameId: g.id }), [nav]);

  // New games since the last fetch: this month's archive (and last month's early in a month), then review the new ones.
  const refresh = useCallback(async () => {
    if (!username) return;
    setRefreshing(true);
    setProblem(undefined);
    try {
      const store = await getStore();
      // Games can have come in since without being reviewed: from Puzzles, or while the app was closed.
      const newest = Math.max(0, ...(games ?? []).map((g) => g.playedAt));
      const since = Math.min(newest, ((await store.getMeta<number>(FETCHED_KEY)) ?? Infinity) - LATE);
      const report = await importChessCom(username, new Date().getDate() <= 3 ? 2 : 1);
      // A month that could not be fetched is not an update.
      if (report.errors.length) setProblem(report.errors[0]);
      else {
        await store.putMeta(FETCHED_KEY, Date.now());
      }
      const fresh = (await store.allGames()).filter((g) => !g.analysedAt && g.playedAt > since).sort((a, b) => b.playedAt - a.playedAt).slice(0, MOST);
      if (fresh.length) enqueue(fresh.map((g) => g.id));
      else if (!report.errors.length && !report.added) setProblem('No newer games on chess.com yet');
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }, [username, games, enqueue]);

  const header = (
    <View>
      {!filtering && <FreshCard />}
      {latest && <LatestGame game={latest} summary={summaries?.get(latest.id)} onOpen={() => open(latest)} onRetry={() => nav.navigate('Review', { gameId: latest.id, retry: true })} />}
      {rest.length > 0 && (
        <View style={s.sectionRow}>
          <Text style={s.section}>{latest ? 'Earlier' : 'Games'}</Text>
          <Text style={s.caption} numberOfLines={1}>
            {problem ?? (username ? `${username} on chess.com${fetchedAt ? ` · ${updated(fetchedAt)}` : ''}` : '')}
          </Text>
        </View>
      )}
    </View>
  );

  return (
    <SafeAreaView style={s.root} edges={['top']}>
      <View style={[s.head, { paddingTop: top }]}>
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
        {searching && (
          <>
            <TextField placeholder="Opponent or opening" value={query} onChangeText={setQuery} autoFocus autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" />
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
          </>
        )}
        <AnalysisLine unreviewed={unreviewed} onReviewAll={() => enqueue(unreviewed.map((g) => g.id))} />
      </View>
      {games && games.length === 0 ? (
        <Empty title="No games yet">
          Import your games with your chess.com username, or paste PGN. Margin reviews each game with Stockfish on this device.
        </Empty>
      ) : (
        <FlatList
          data={rest}
          keyExtractor={(g) => g.id}
          ListHeaderComponent={header}
          renderItem={({ item }) => <GameRow game={item} summary={summaries?.get(item.id)} onPress={() => open(item)} />}
          ItemSeparatorComponent={() => <View style={s.sep} />}
          contentContainerStyle={s.list}
          contentInsetAdjustmentBehavior="automatic"
          refreshControl={username ? <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={color.text3} /> : undefined}
        />
      )}
    </SafeAreaView>
  );
}

function updated(at: number): string {
  const m = Math.round((Date.now() - at) / 60_000);
  if (m < 1) return 'updated now';
  if (m < 60) return `updated ${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `updated ${h} h ago` : `updated ${formatDate(at)}`;
}

/** The most recent game: its final position, what happened, and Review / Retry. */
function LatestGame({ game, summary, onOpen, onRetry }: { game: Game; summary?: GameSummary; onOpen(): void; onRetry(): void }) {
  const plies = useStoreQuery((s) => s.plies(game.id), [game.id], ['plies']);
  const look = useBoardLook();
  const current = useAnalysis((s) => s.currentId === game.id);
  const pct = useAnalysis((s) => (s.currentId === game.id && s.evals.total ? Math.round((s.evals.done / s.evals.total) * 100) : undefined));
  const me = game.myColor;
  const fen = plies?.at(-1)?.fenAfter ?? game.initialFen;
  const detail = [resultDetail(game, plies?.at(-1)?.moveNumber), timeControlLabel(game)].filter(Boolean).join(' · ');
  const counts = me && summary ? summary.counts[me] : undefined;
  const errors = counts ? ERRORS.reduce((n, c) => n + (counts[c] ?? 0), 0) : 0;
  return (
    <View style={s.latest}>
      <Text style={s.section}>Latest</Text>
      <Pressable onPress={onOpen} accessibilityRole="button" style={({ pressed }) => [s.latestRow, pressed && s.pressed]} testID="latest-game">
        <View style={s.mini} pointerEvents="none">
          <Board fen={fen} orientation={me === 'b' ? 'black' : 'white'} theme={look.theme} pieceSet={look.pieceSet} size={104} coordinates={false} />
        </View>
        <View style={s.latestText}>
          <Text style={s.latestTitle}>{resultHeadline(game)}</Text>
          {detail ? <Text style={s.latestDetail}>{detail}</Text> : null}
          <View style={s.figures}>
            {current ? (
              <Text style={s.figure}>Reviewing · {pct ?? 0}%</Text>
            ) : me && summary ? (
              <>
                <Text style={s.figure}>{formatPct(summary.accuracy[me])} accuracy</Text>
                {ERRORS.map((c) =>
                  counts?.[c] ? (
                    <View key={c} style={s.count}>
                      <ClassGlyph cls={c} size={13} />
                      <Text style={s.figure}>{counts[c]}</Text>
                    </View>
                  ) : null,
                )}
              </>
            ) : !game.analysedAt ? (
              <Text style={s.figure}>Not reviewed yet</Text>
            ) : null}
          </View>
        </View>
      </Pressable>
      <View style={s.latestActions}>
        <Button label={game.analysedAt ? 'Review' : 'Review game'} variant="primary" onPress={onOpen} style={s.latestButton} testID="latest-review" />
        {game.analysedAt && errors > 0 && <Button label={`Retry ${errors} ${errors === 1 ? 'move' : 'moves'}`} onPress={onRetry} style={s.latestButton} testID="latest-retry" />}
      </View>
    </View>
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
  // On an iPad the names and results stay close enough to read as one row.
  list: { width: '100%', maxWidth: LIST_MAX, alignSelf: 'center', paddingBottom: space(8) },
  latest: { paddingHorizontal: space(5), paddingTop: space(4), paddingBottom: space(6), gap: space(3) },
  section: { fontFamily: font.sansMedium, fontSize: 13, color: color.text3 },
  latestRow: { flexDirection: 'row', gap: space(4), alignItems: 'flex-start', borderRadius: radius.control },
  pressed: { opacity: 0.8 },
  mini: { width: 104, height: 104, borderRadius: 4, overflow: 'hidden' },
  latestText: { flex: 1, gap: space(1) },
  latestTitle: { fontFamily: font.serif, fontSize: 21, lineHeight: 26, color: color.text },
  latestDetail: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: color.text3 },
  figures: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space(3), marginTop: space(2) },
  figure: { fontFamily: font.mono, fontSize: 13, color: color.text2, fontVariant: ['tabular-nums'] },
  count: { flexDirection: 'row', alignItems: 'center', gap: space(1) },
  latestActions: { flexDirection: 'row', gap: space(2), marginTop: space(1) },
  latestButton: { flex: 1, height: 44, borderRadius: radius.sheet },
  sectionRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space(3), paddingHorizontal: space(5), paddingBottom: space(1) },
  caption: { flexShrink: 1, fontFamily: font.sans, fontSize: 12, color: color.text3 },
  head: { width: '100%', maxWidth: LIST_MAX, alignSelf: 'center', paddingHorizontal: space(5), gap: space(3) },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: font.serifMedium, fontSize: 34, color: color.text },
  headActions: { flexDirection: 'row', gap: space(5), alignItems: 'center' },
  analysisRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 32 },
  analysisText: { fontFamily: font.sans, fontSize: 14, color: color.text2, fontVariant: ['tabular-nums'] },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: color.rule, marginHorizontal: space(5) },
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(5), gap: space(3) },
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
