import { useMemo, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { blindSpotLine, blindSpots, recentGames } from '@margin/core/trainer/focus';
import { computeStats, measured, puzzleToChesscom, themeLabel } from '@margin/core/trainer/puzzles';
import { formatDate, formatSpent } from '@margin/app/lib/format';
import { Empty, Rule } from '../../design/components';
import { Columns, usePage } from '../../design/Page';
import { color, font, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import { dueReviews, loadRating } from './data';
import { RatingChart } from './RatingChart';
import { useTrainerConfig } from './useTrainerConfig';
import type { RootStackParams } from '../../navigation/types';

const GENERIC = ['short', 'long', 'veryLong', 'oneMove', 'advantage', 'crushing', 'middlegame', 'endgame', 'opening'];

/** Rating, blind spots and results by theme (the desktop's Progress tab). */
export function ProgressView() {
  const { tablet: wide, page } = usePage();
  const attempts = useStoreQuery((s) => s.allAttempts(), [], ['puzzle_attempts']);
  const reviewCount = useStoreQuery((s) => dueReviews(s), [], ['puzzle_review']);
  const rating = useStoreQuery((s) => loadRating(s), [], ['meta']);
  const bank = useMemo(() => measured(attempts ?? []), [attempts]);
  const stats = useMemo(() => computeStats(bank), [bank]);
  const summaries = useStoreQuery((st) => st.summaries(), [], ['game_summary']);
  const spots = useMemo(() => blindSpots(summaries ?? [], attempts ?? [], Date.now()), [summaries, attempts]);
  const games = recentGames(summaries ?? []).length;
  const line = blindSpotLine(spots, games);
  const cfg = useTrainerConfig();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const practise = (theme: string) => {
    cfg.set({ mode: 'bank', level: 'match', themes: [theme] });
    nav.navigate('Tabs', { screen: 'Tactics', params: { practice: Date.now() } });
  };
  const misses = useMemo(
    () =>
      [...(attempts ?? [])]
        .filter((a) => !a.solved)
        .reverse()
        .slice(0, 12),
    [attempts],
  );

  if (!attempts) return null;
  if (!attempts.length && !spots.length) return <Empty title="No puzzles yet">Solve a few puzzles or review some games, and your rating and blind spots will show up here.</Empty>;

  return (
    <ScrollView contentContainerStyle={s.body} testID="progress">
      <View style={[page, s.page]}>
        <View style={s.figures}>
          <Figure
            big
            label="Puzzle rating"
            value={rating ? String(Math.round(rating.rating)) : '–'}
            sub={rating ? `≈ chess.com ${puzzleToChesscom(rating.rating)} · ${rating.rd > 110 ? 'provisional' : `±${Math.round(rating.rd * 2)}`}` : ''}
          />
          <Figure label="Solved" value={stats.attempts ? `${Math.round(stats.successRate * 100)}%` : '–'} sub={`${stats.solved} of ${stats.attempts}, first tries`} wide={wide} />
          <Figure label="Avg solved rating" value={stats.avgSolvedRating ? String(stats.avgSolvedRating) : '–'} sub={stats.performance ? `performance ${stats.performance}` : ''} wide={wide} />
          <Figure label="Average time" value={stats.attempts ? formatSpent(stats.avgTimeMs) : '–'} sub="per puzzle" wide={wide} />
          <Figure label="Best streak" value={String(stats.bestStreak)} sub={`current ${stats.currentStreak}`} wide={wide} />
          <Figure label="Due for review" value={String(reviewCount ?? 0)} sub="missed puzzles" wide={wide} testID="due-figure" />
        </View>

        <Columns
          gap={space(6)}
          left={
            <View style={s.page}>
              {stats.ratingHistory.length > 1 && (
                <Section title="Rating" aside={`${stats.ratingHistory.length} rated puzzles`}>
                  <RatingChart points={stats.ratingHistory} />
                </Section>
              )}

              {spots.length > 0 && (
                <Section title="Blind spots" aside={games ? `against your last ${games === 1 ? 'game' : `${games} games`}` : 'review games to compare'}>
                  {line && <Text style={s.spotLine}>{line}</Text>}
                  {spots.map((t) => (
                    <Pressable
                      key={t.theme}
                      onPress={() => practise(t.theme)}
                      accessibilityRole="button"
                      accessibilityHint="Practise it"
                      testID={`spot-${t.theme}`}
                      style={({ pressed }) => [s.spot, pressed && s.pressed]}
                    >
                      <View style={s.spotText}>
                        <Text style={s.spotName}>{t.name.charAt(0).toUpperCase() + t.name.slice(1)}</Text>
                        <Text style={s.quiet}>
                          {[t.puzzles && `${t.puzzles.solved} of ${t.puzzles.attempts} in puzzles`, t.inGames && `missed ${t.inGames.missed}, allowed ${t.inGames.allowed}`]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>
                      {t.trend && t.trend.recent !== t.trend.before && (
                        <Text style={[s.quiet, t.trend.recent < t.trend.before ? s.good : s.bad]}>{t.trend.recent < t.trend.before ? 'fewer' : 'more'}</Text>
                      )}
                      <Text style={s.practise}>Practise</Text>
                    </Pressable>
                  ))}
                </Section>
              )}
            </View>
          }
          right={
            <View style={s.page}>
              <Section title="Recent misses">
                {misses.length ? (
                  misses.map((m) => (
                    <View key={m.uid ?? `${m.puzzleId}:${m.at}`} style={s.row}>
                      <Text style={[s.mono, s.missRating]}>{m.puzzle.source ? 'your game' : m.puzzleRating}</Text>
                      <Text style={s.rowText} numberOfLines={1}>
                        {m.themes
                          .filter((t) => !GENERIC.includes(t))
                          .map(themeLabel)
                          .slice(0, 3)
                          .join(' · ') || '–'}
                      </Text>
                      <Text style={s.quiet}>{formatDate(m.at)}</Text>
                    </View>
                  ))
                ) : (
                  <Text style={s.quiet}>None</Text>
                )}
              </Section>

              {stats.themes.length > 0 && (
                <Section title="By theme">
                  {stats.themes.map((t) => {
                    const judged = stats.performance !== undefined && t.attempts >= 6;
                    return (
                      <View key={t.theme} style={s.themeRow}>
                        <View style={s.themeHead}>
                          <Text style={s.rowText}>{themeLabel(t.theme)}</Text>
                          <Text style={[s.mono, judged ? (t.performance >= stats.performance! ? s.good : s.bad) : s.dim]}>{t.performance}</Text>
                        </View>
                        <Text style={s.themeFigures}>
                          {t.attempts} {t.attempts === 1 ? 'puzzle' : 'puzzles'} · {Math.round(t.successRate * 100)}% solved · avg solved rating {t.avgSolvedRating ?? '–'} · {formatSpent(t.avgTimeMs)}
                        </Text>
                        <View style={s.bar}>
                          <View style={[s.barFill, { width: `${Math.round(t.successRate * 100)}%` }]} />
                        </View>
                      </View>
                    );
                  })}
                </Section>
              )}
            </View>
          }
        />
        <Text style={s.note}>
          Ratings use Glicko-2 on the Lichess puzzle scale. The chess.com figures are estimates from published rating comparisons; chess.com does not publish a puzzle-rating conversion. Puzzles from
          your own games and repeats of ones you missed are left out.
        </Text>
      </View>
    </ScrollView>
  );
}

function Figure({ label, value, sub, big, wide, testID }: { label: string; value: string; sub?: string; big?: boolean; wide?: boolean; testID?: string }) {
  return (
    <View style={[s.figure, big ? s.figureBig : wide ? s.figureWide : null]} testID={testID}>
      <Text style={s.figureLabel}>{label}</Text>
      <Text style={[s.figureValue, big && s.figureValueBig]}>{value}</Text>
      {sub ? <Text style={s.figureSub}>{sub}</Text> : null}
    </View>
  );
}

function Section({ title, aside, children, style }: { title: string; aside?: string; children: ReactNode; style?: false | object }) {
  return (
    <View style={[s.section, style]}>
      <Rule />
      <View style={s.sectionHead}>
        <Text style={s.h}>{title}</Text>
        {aside ? <Text style={s.aside}>{aside}</Text> : null}
      </View>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  body: { paddingHorizontal: space(5), paddingTop: space(4), paddingBottom: space(16) },
  page: { gap: space(6) },
  figures: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space(5) },
  figure: { width: '50%', gap: 2, paddingRight: space(3) },
  figureWide: { width: '20%' },
  figureBig: { width: '100%' },
  figureLabel: { fontFamily: font.sans, fontSize: 13, color: color.text2 },
  figureValue: { fontFamily: font.serif, fontSize: 32, lineHeight: 40, color: color.text, fontVariant: ['tabular-nums'] },
  figureValueBig: { fontSize: 56, lineHeight: 62 },
  figureSub: { fontFamily: font.sans, fontSize: 12, lineHeight: 16, color: color.text3 },
  section: { gap: space(3) },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space(3), marginTop: space(2) },
  h: { fontFamily: font.serifMedium, fontSize: 22, color: color.text },
  aside: { fontFamily: font.sans, fontSize: 12, color: color.text3, flexShrink: 1, textAlign: 'right' },
  spotLine: { fontFamily: font.serif, fontSize: 18, lineHeight: 25, color: color.text },
  spot: { flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 52, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule },
  spotText: { flex: 1, gap: 2 },
  spotName: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  practise: { fontFamily: font.sansMedium, fontSize: 14, color: color.text2 },
  pressed: { backgroundColor: color.surface },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 28 },
  rowText: { flex: 1, fontFamily: font.sans, fontSize: 15, color: color.text },
  mono: { fontFamily: font.mono, fontSize: 14, color: color.text, fontVariant: ['tabular-nums'] },
  missRating: { width: 76, color: color.text2 },
  good: { color: color.positive },
  bad: { color: color.accentInk },
  dim: { color: color.text3 },
  quiet: { fontFamily: font.sans, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  themeRow: { gap: 2, paddingVertical: space(1) },
  themeHead: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  themeFigures: { fontFamily: font.mono, fontSize: 12, lineHeight: 18, color: color.text3, fontVariant: ['tabular-nums'] },
  bar: { height: 2, backgroundColor: color.rule, marginTop: space(1) },
  barFill: { height: 2, backgroundColor: color.text3 },
  note: { fontFamily: font.sans, fontSize: 13, lineHeight: 19, color: color.text3 },
});
