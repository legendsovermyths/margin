import { useMemo, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { computeStats, lichessToChesscom, themeLabel, type ThemeStat } from '@margin/core/trainer/puzzles';
import { formatDate, formatSpent } from '@margin/app/lib/format';
import { Empty, Rule } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import { loadRating } from './data';
import { RatingChart } from './RatingChart';

const GENERIC = ['short', 'long', 'veryLong', 'oneMove', 'advantage', 'crushing', 'middlegame', 'endgame', 'opening'];

/** Rating, strengths and weak spots from every attempt (the desktop's Progress tab). */
export function ProgressView({ wide }: { wide: boolean }) {
  const attempts = useStoreQuery((s) => s.allAttempts(), [], ['puzzle_attempts']);
  const reviewCount = useStoreQuery(async (s) => (await s.allPuzzleReviews()).length, [], ['puzzle_review']);
  const rating = useStoreQuery((s) => loadRating(s), [], ['meta']);
  const bank = useMemo(() => (attempts ?? []).filter((a) => a.source !== 'games'), [attempts]);
  const stats = useMemo(() => computeStats(bank), [bank]);
  const misses = useMemo(() => [...(attempts ?? [])].filter((a) => !a.solved).reverse().slice(0, 12), [attempts]);

  if (!attempts) return null;
  if (!attempts.length) return <Empty title="No puzzles yet">Solve a few puzzles in Train and your rating, strengths and weak spots will show up here.</Empty>;

  return (
    <ScrollView contentContainerStyle={[s.body, wide && s.bodyWide]} testID="progress">
      <View style={s.figures}>
        <Figure
          big
          label="Puzzle rating"
          value={rating ? String(Math.round(rating.rating)) : '–'}
          sub={rating ? `≈ chess.com ${lichessToChesscom(rating.rating)} · ${rating.rd > 110 ? 'provisional' : `±${Math.round(rating.rd * 2)}`}` : ''}
        />
        <Figure label="Solved" value={`${Math.round(stats.successRate * 100)}%`} sub={`${stats.solved} of ${stats.attempts} rated and casual puzzles`} wide={wide} />
        <Figure label="Average solved rating" value={stats.avgSolvedRating ? String(stats.avgSolvedRating) : '–'} sub={stats.performance ? `performance ${stats.performance}` : ''} wide={wide} />
        <Figure label="Average time" value={formatSpent(stats.avgTimeMs)} sub="per puzzle" wide={wide} />
        <Figure label="Best streak" value={String(stats.bestStreak)} sub={`current ${stats.currentStreak}`} wide={wide} />
        <Figure label="Due for review" value={String(reviewCount ?? 0)} sub="missed puzzles" wide={wide} testID="due-figure" />
      </View>

      {stats.ratingHistory.length > 1 && (
        <Section title="Rating" aside={`${stats.ratingHistory.length} rated puzzles`}>
          <RatingChart points={stats.ratingHistory} />
        </Section>
      )}

      <View style={wide && s.columns}>
        <Section title="Strongest themes" aside="performance vs your overall" style={wide && s.column}>
          <ThemeList items={stats.strengths} overall={stats.performance} empty="Solve at least 6 puzzles in a theme to see it here." />
        </Section>
        <Section title="Weakest themes" aside="train these next" style={wide && s.column}>
          <ThemeList items={stats.weaknesses} overall={stats.performance} empty="No clear weak spot yet." />
        </Section>
      </View>

      <Section title="Recent misses">
        {misses.length ? (
          misses.map((m) => (
            <View key={m.uid ?? `${m.puzzleId}:${m.at}`} style={s.row}>
              <Text style={[s.mono, s.missRating]}>{m.source === 'games' ? 'your game' : m.puzzleRating}</Text>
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
      <Text style={s.note}>
        Ratings use Glicko-2 on the Lichess puzzle scale. The chess.com figures are estimates from published rating comparisons; chess.com does not publish a puzzle-rating conversion. Puzzles from
        your own games are not rated.
      </Text>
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

function ThemeList({ items, overall, empty }: { items: ThemeStat[]; overall?: number; empty: string }) {
  if (!items.length) return <Text style={s.quiet}>{empty}</Text>;
  return (
    <>
      {items.map((t) => (
        <View key={t.theme} style={s.row}>
          <Text style={s.rowText}>{themeLabel(t.theme)}</Text>
          <Text style={s.mono}>{t.performance}</Text>
          <Text style={[s.mono, s.diff, overall !== undefined && t.performance >= overall ? s.good : s.bad]}>
            {overall !== undefined ? `${t.performance >= overall ? '+' : '−'}${Math.abs(t.performance - overall)}` : ''}
          </Text>
          <Text style={[s.quiet, s.ratio]}>
            {t.solved}/{t.attempts}
          </Text>
        </View>
      ))}
    </>
  );
}

const s = StyleSheet.create({
  body: { paddingHorizontal: space(4), paddingTop: space(4), paddingBottom: space(16), gap: space(6) },
  bodyWide: { paddingHorizontal: space(6) },
  figures: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space(5) },
  figure: { width: '50%', gap: 2, paddingRight: space(3) },
  figureWide: { width: '20%' },
  figureBig: { width: '100%' },
  figureLabel: { fontFamily: font.sans, fontSize: 13, color: color.text2 },
  figureValue: { fontFamily: font.serif, fontSize: 32, lineHeight: 40, color: color.text, fontVariant: ['tabular-nums'] },
  figureValueBig: { fontSize: 56, lineHeight: 62 },
  figureSub: { fontFamily: font.sans, fontSize: 12, lineHeight: 16, color: color.text3 },
  columns: { flexDirection: 'row', gap: space(8) },
  column: { flex: 1 },
  section: { gap: space(3) },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space(3), marginTop: space(2) },
  h: { fontFamily: font.serifMedium, fontSize: 22, color: color.text },
  aside: { fontFamily: font.sans, fontSize: 12, color: color.text3, flexShrink: 1, textAlign: 'right' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 28 },
  rowText: { flex: 1, fontFamily: font.sans, fontSize: 15, color: color.text },
  mono: { fontFamily: font.mono, fontSize: 14, color: color.text, fontVariant: ['tabular-nums'] },
  missRating: { width: 76, color: color.text2 },
  diff: { width: 48, textAlign: 'right' },
  ratio: { width: 44, textAlign: 'right' },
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
