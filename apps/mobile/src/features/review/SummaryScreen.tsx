import { useCallback, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Color } from '@margin/core/types';
import { formatDate, formatPct } from '@margin/app/lib/format';
import { CHESSCOM_STATS, gameNews, type GameNews } from '@margin/app/journey/journey';
import type { ChesscomStats } from '@margin/core/journey/ratings';
import { phasesOf } from '@margin/app/review/story';
import { useAnalysis } from '../../analysis/manager';
import { FrameHeader, HeaderButton } from '../../design/BoardFrame';
import { Button, Empty } from '../../design/components';
import { Fade } from '../../design/Fade';
import { Columns, oneColumn, usePage } from '../../design/Page';
import { Icon } from '../../design/icons';
import { showMenu, showMessage } from '../../design/sheet';
import { color, font, radius, space } from '../../design/tokens';
import type { SummaryProps } from '../../navigation/types';
import { EvalLine, PhaseLabels } from './EvalGraph';
import { shareAnnotatedPgn } from './exportPgn';
import { timeControlLabel } from './logic';
import { resultDetail, resultHeadline } from '@margin/app/lib/result';
import { MovesSection, ReportSections } from './sections';
import { Chapters, ChapterStrip, PhaseRow, StoryRows, StoryText } from './Story';
import { startLabel, type Start } from '@margin/app/review/start';
import { openingRecord, recordText } from '@margin/core/patterns/patterns';
import { useStoreQuery } from '../../data/hooks';
import { useStart } from './useStart';
import { useStory } from './useStory';
import { useRefreshOutdated, useReviewData, type ReviewData } from './useReviewData';

const BUTTON = 48;

/**
 * A game at a glance, before its review: the result, how it went, both
 * accuracies, the game in chapters and how you played, then the rest of the
 * report. Nothing above the report names a move; a chapter opens the board.
 * Start review is always in reach at the bottom.
 */
export function SummaryScreen({ route, navigation }: SummaryProps) {
  const { gameId } = route.params;
  const data = useReviewData(gameId);
  const insets = useSafeAreaInsets();
  useRefreshOutdated(data);
  const { start } = useStart(data);
  const { page } = usePage();

  const routes = navigation.getState().routes;
  const below = routes[routes.length - 2];
  const fromReview = below?.name === 'Review' && (below.params as { gameId?: string } | undefined)?.gameId === gameId;
  /** Back to the review if it's under this screen, else a new one: at `ply`, or where it stood. */
  const openReview = useCallback(
    (ply?: number) => {
      if (fromReview) {
        if (ply === undefined) navigation.goBack();
        else navigation.popTo('Review', { gameId, ply, guide: false }, { merge: true });
      } else navigation.push('Review', ply === undefined ? { gameId } : { gameId, ply });
    },
    [fromReview, navigation, gameId],
  );

  /** Straight into the guided moments. */
  const guide = useCallback(() => {
    if (fromReview) navigation.popTo('Review', { gameId, guide: true }, { merge: true });
    else navigation.push('Review', { gameId, guide: true });
  }, [fromReview, navigation, gameId]);
  const guided = !!start?.moments.length;

  const header = (
    <FrameHeader
      left={
        <HeaderButton label="Back" onPress={() => navigation.goBack()} testID="back">
          <Icon name="back" color={color.text} size={24} />
        </HeaderButton>
      }
    >
      {data && (
        <HeaderButton
          label="More"
          testID="more"
          onPress={() =>
            showMenu({
              items: [
                { label: 'Open in analysis board', onPress: () => navigation.navigate('Tabs', { screen: 'Analysis', params: { gameId, ply: 0 } }) },
                ...(data.complete
                  ? [{ label: 'Share annotated PGN', onPress: () => void shareAnnotatedPgn(data).catch((e: Error) => showMessage({ title: 'Could not share the PGN', message: e.message })) }]
                  : []),
              ],
            })
          }
        >
          <Icon name="more" color={color.text2} size={24} />
        </HeaderButton>
      )}
    </FrameHeader>
  );

  if (data === undefined) return <View style={s.root} />;
  if (data === null)
    return (
      <View style={[s.root, { paddingTop: insets.top }]}>
        {header}
        <Empty title="This game is no longer in your library" />
      </View>
    );

  const bottom = Math.max(insets.bottom, space(3));
  return (
    <View style={[s.root, { paddingTop: insets.top }]} testID="summary">
      <View style={{ paddingLeft: insets.left, paddingRight: insets.right }}>{header}</View>
      <ScrollView
        style={s.flex}
        contentContainerStyle={[s.content, { paddingLeft: insets.left + space(5), paddingRight: insets.right + space(5), paddingBottom: bottom + BUTTON + space(12) }]}
      >
        <View style={page}>
          <Summary data={data} start={start} onOpen={openReview} />
        </View>
      </ScrollView>
      <View pointerEvents="box-none" style={[s.footer, { paddingBottom: bottom + space(1), paddingLeft: insets.left + space(5), paddingRight: insets.right + space(5) }]}>
        <Fade side="bottom" size={bottom + BUTTON + space(12)} solid={0.65} />
        <View style={[oneColumn, s.footerRow]}>
          {guided && (
            <Pressable onPress={guide} accessibilityRole="button" testID="start-guide" style={({ pressed }) => [s.start, s.flex, pressed && s.pressed]}>
              <Text style={s.startText}>{startLabel(start)}</Text>
            </Pressable>
          )}
          <Pressable
            onPress={() => openReview()}
            accessibilityRole="button"
            testID="start-review"
            style={({ pressed }) => [s.start, guided ? s.startSecond : s.flex, pressed && s.pressed]}
          >
            <Text style={[s.startText, guided && s.startSecondText]}>{fromReview ? (guided ? 'Board' : 'Back to review') : guided ? 'All moves' : data.complete ? 'Start review' : 'Open the review'}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function Summary({ data, start, onOpen }: { data: ReviewData; start?: Start; onOpen(ply?: number): void }) {
  const { game } = data;
  const opening = data.opening?.opening;
  const summaries = useStoreQuery((x) => x.summaries(), [], ['game_summary']);
  const told = useStory(data, start?.takeaway?.tip);
  const games = useStoreQuery((x) => x.allGames(), [], ['games']);
  const chesscom = useStoreQuery((x) => x.getMeta<ChesscomStats>(CHESSCOM_STATS), [], [`meta:${CHESSCOM_STATS}`]);
  const news = useMemo((): GameNews => (games && summaries ? gameNews(game, games, summaries, chesscom) : {}), [games, summaries, game, chesscom]);
  const phases = useMemo(() => phasesOf(game, data.accuracy, summaries ?? []), [game, data.accuracy, summaries]);
  const record = openingRecord(summaries ?? [], opening?.name, game.myColor);
  const meta = [timeControlLabel(game), game.playedAt ? formatDate(game.playedAt) : undefined, opening ? `${opening.eco} ${opening.name}` : undefined].filter(Boolean).join(' · ');
  const winner: Color | undefined = game.result === '1-0' ? 'w' : game.result === '0-1' ? 'b' : undefined;
  const analysing = useAnalysis((s) => s.currentId === game.id);
  const progress = useAnalysis((s) => (s.currentId === game.id ? s.progress : undefined));

  const { two } = usePage();
  const detail = resultDetail(game, data.plies.at(-1)?.moveNumber);

  const story = (
    <>
      {meta ? <Text style={s.meta}>{meta}</Text> : null}
      <Text style={s.headline} accessibilityRole="header">
        {resultHeadline(game)}
      </Text>
      {detail || news.rating ? <Text style={s.detail}>{[detail, news.rating].filter(Boolean).join(' · ')}</Text> : null}
      {news.line && (
        <Text style={s.news} testID="game-news">
          {news.line}
        </Text>
      )}
      {analysing && (
        <View style={s.status}>
          <Text style={s.statusText}>
            {progress?.label ?? 'Reviewing'} · {Math.round((progress?.overall ?? 0) * 100)}%
          </Text>
          <View style={s.progress}>
            <View style={[s.progressFill, { width: `${Math.round((progress?.overall ?? 0) * 100)}%` }]} />
          </View>
        </View>
      )}

      {told && <StoryText told={told} />}

      <View style={s.players}>
        {(['w', 'b'] as Color[]).map((c) => {
          const p = c === 'w' ? game.white : game.black;
          const acc = c === 'w' ? data.accuracy?.white : data.accuracy?.black;
          const right = c === 'b';
          return (
            <View key={c} style={[s.player, right && s.playerRight]}>
              <View style={[s.who, right && s.whoRight]}>
                <View style={[s.chip, c === 'w' ? s.chipW : s.chipB]} />
                <Text style={s.name} numberOfLines={1}>
                  {game.myColor === c ? 'You' : p.name}
                </Text>
                {p.rating ? <Text style={s.rating}>{p.rating}</Text> : null}
              </View>
              <Text style={[s.accuracy, winner && winner !== c && s.accuracyLost]}>{formatPct(acc)}</Text>
              <Text style={s.accuracyLabel}>accuracy</Text>
            </View>
          );
        })}
      </View>
      {start?.accuracy.map((a) => a.color === game.myColor && a.context && <Text key={a.color} style={s.context}>{`Yours is ${a.context}`}</Text>)}

      <View style={s.chart}>
        <EvalLine data={data} height={two ? 150 : 112} phases onPick={(i) => onOpen(i)} testID="summary-eval" />
        {told && <ChapterStrip told={told} plies={data.plies.length} />}
        <PhaseLabels data={data} />
      </View>
    </>
  );

  const chapters = (
    <>
      <Text style={[s.section, two && s.sectionFirst]} accessibilityRole="header">
        The game in chapters
      </Text>
      {told ? (
        <>
          <Chapters told={told} onOpen={onOpen} />
          <StoryRows told={told} onOpen={onOpen} />
        </>
      ) : (
        <Text style={s.quiet}>{game.result === '*' ? 'This game has no result' : analysing ? 'Available when the review finishes' : data.complete ? 'Too short to tell' : 'This game has not been reviewed yet'}</Text>
      )}
    </>
  );

  const played = data.accuracy && (
    <>
      <Text style={s.section} accessibilityRole="header">
        {game.myColor ? 'How you played' : 'How they played'}
      </Text>
      <PhaseRow phases={phases} />
    </>
  );

  const moves = data.accuracy && (
    <View style={s.moves}>
      <MovesSection data={data} />
    </View>
  );

  const yours = record && (
    <Text style={s.record}>
      Your record in the {record.name}: {recordText(record)} as {record.color === 'w' ? 'White' : 'Black'}.
    </Text>
  );

  return (
    <>
      <Columns
        wideLeft
        left={
          <>
            {story}
            {two && played}
            {two && yours}
          </>
        }
        right={
          <>
            {chapters}
            {!two && played}
            {moves}
            {!two && yours}
          </>
        }
      />
      <View style={s.report}>
        <ReportSections data={data} onJump={(i) => onOpen(i)} />
      </View>
      {!game.analysedAt && !analysing && (
        <View style={s.unreviewed}>
          <Button label="Review this game" onPress={() => onOpen()} />
        </View>
      )}
    </>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  content: { paddingTop: space(2) },
  meta: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: color.text3 },
  headline: { marginTop: space(1) + 2, fontFamily: font.serifMedium, fontSize: 30, lineHeight: 36, color: color.text },
  detail: { marginTop: space(1), fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
  news: { marginTop: space(3), fontFamily: font.serif, fontSize: 19, lineHeight: 26, color: color.text },
  context: { marginTop: space(2), fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  footerRow: { flexDirection: 'row', gap: space(2) },
  startSecond: { paddingHorizontal: space(5), backgroundColor: color.raised },
  startSecondText: { color: color.text },
  status: { marginTop: space(4), gap: space(2) },
  statusText: { fontFamily: font.sans, fontSize: 14, color: color.text2, fontVariant: ['tabular-nums'] },
  progress: { height: 1, backgroundColor: color.ruleStrong },
  progressFill: { height: 1, backgroundColor: color.text },
  players: { flexDirection: 'row', gap: space(4), marginTop: space(5) + 2 },
  player: { flex: 1 },
  playerRight: { alignItems: 'flex-end' },
  who: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  whoRight: { justifyContent: 'flex-end' },
  chip: { width: 10, height: 10, borderRadius: 2, borderWidth: 1, borderColor: color.ruleStrong },
  chipW: { backgroundColor: color.text },
  chipB: { backgroundColor: '#2B2D33' },
  name: { flexShrink: 1, fontFamily: font.sansMedium, fontSize: 14, color: color.text },
  rating: { fontFamily: font.mono, fontSize: 12, color: color.text3, fontVariant: ['tabular-nums'] },
  accuracy: { marginTop: space(1) + 2, fontFamily: font.serif, fontSize: 52, lineHeight: 60, color: color.text, fontVariant: ['tabular-nums'] },
  accuracyLost: { color: color.text2 },
  accuracyLabel: { fontFamily: font.sans, fontSize: 12, lineHeight: 16, color: color.text3 },
  chart: { marginTop: space(6) },
  section: { marginTop: space(6) + 2, marginBottom: space(1), fontFamily: font.serifMedium, fontSize: 21, lineHeight: 28, color: color.text },
  sectionFirst: { marginTop: 0 },
  quiet: { marginTop: space(2), fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text3 },
  moves: { marginTop: space(5) },
  record: { marginTop: space(6), fontFamily: font.sans, fontSize: 15, lineHeight: 22, color: color.text2 },
  report: { marginTop: space(10) },
  unreviewed: { marginTop: space(6), flexDirection: 'row' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  start: { height: BUTTON, borderRadius: radius.sheet, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.85 },
  startText: { fontFamily: font.sansMedium, fontSize: 16, color: color.onPrimary },
});
