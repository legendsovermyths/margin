import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { playSound } from '../../lib/sound';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { puzzleToChesscom } from '@margin/core/trainer/puzzles';
import { formatPct } from '@margin/app/lib/format';
import { useStoreQuery } from '../../data/hooks';
import { Icon } from '../../design/icons';
import type { RootStackParams } from '../../navigation/types';
import { loadRating } from '../tactics/data';
import { RatingChart } from '../tactics/RatingChart';
import { youStats } from './youStats';
import { LEVELS, readLevel } from '@margin/core/level/rating';
import { ENGINE_PRESETS, type EnginePreset } from '@margin/core/types';
import { BOARD_THEME_IDS, PIECE_SETS, type BoardThemeId, type PieceSetId } from '../../board';
import { Choice, Rule } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { updateSettings, useSettings } from '../../data/settings';
import { AccountSection } from './AccountSection';
import { ReportsBlock } from './ReportsBlock';
import { STOPS, readStop } from '@margin/core/guide/guide';
import { useTrainerConfig } from '../tactics/useTrainerConfig';

const LEVEL_ITEMS = [{ id: 'auto', label: 'Automatic' }, ...LEVELS.map((l) => ({ id: String(l), label: String(l) })), { id: 'strict', label: 'Strict' }];

const PRESET_HINT: Record<EnginePreset, string> = {
  fast: 'Quickest, a million positions searched on every close move',
  balanced: 'The desktop default, two million on every close move',
  deep: 'Slowest and most thorough, eight million on every close move',
};

export function SettingsScreen() {
  const v = useSettings((s) => s.values);
  const preset = (v.enginePreset as EnginePreset) ?? 'fast';
  const training = useTrainerConfig();
  return (
    <SafeAreaView style={s.root} edges={['top']}>
    <ScrollView style={s.root} contentContainerStyle={s.body}>
      <Text style={s.title}>You</Text>
      <YouSection />
      <Rule />
      <AccountSection />
      <Rule />
      <Section title="Review">
        <Text style={s.label}>Engine depth</Text>
        <Choice
          label="Engine depth"
          value={preset}
          onChange={(p) => void updateSettings({ enginePreset: p })}
          items={(Object.keys(ENGINE_PRESETS) as EnginePreset[]).map((id) => ({ id, label: ENGINE_PRESETS[id].label }))}
        />
        <Text style={s.hint}>{PRESET_HINT[preset]}. Every device grades a game the same way at the same depth.</Text>
        <Text style={s.label}>My level</Text>
        <Choice label="My level" value={String(readLevel(v.level))} onChange={(l) => void updateSettings({ level: l === 'auto' || l === 'strict' ? l : Number(l) })} items={LEVEL_ITEMS} />
        <Text style={s.hint}>
          {readLevel(v.level) === 'auto'
            ? 'Your rating in each game. An error counts when players like you could have found better; the rest become finer points.'
            : readLevel(v.level) === 'strict'
              ? 'Every move is judged as a master’s would be.'
              : 'A chess.com rating. Your moves are judged by what players at that level find.'}
        </Text>
        <Text style={s.label}>Try before the answer</Text>
        <Choice
          label="Try before the answer"
          value={v.tryFirst === false ? 'off' : 'on'}
          onChange={(x) => void updateSettings({ tryFirst: x === 'on' })}
          items={[
            { id: 'on', label: 'On' },
            { id: 'off', label: 'Off' },
          ]}
        />
        <Text style={s.hint}>In a guided review you play your own move at each moment first. Turn it off to go straight to the answers.</Text>
        <Text style={s.label}>Next key moment stops at</Text>
        <Choice label="Next key moment stops at" value={readStop(v.stopAt)} onChange={(x) => void updateSettings({ stopAt: x })} items={[...STOPS]} />
        <Text style={s.label}>Explanations</Text>
        <Choice
          label="Explanations"
          value={v.notes === 'short' ? 'short' : 'full'}
          onChange={(x) => void updateSettings({ notes: x })}
          items={[
            { id: 'full', label: 'Full' },
            { id: 'short', label: 'Short' },
          ]}
        />
        <Text style={s.hint}>Short leaves out the finer points and what to do next time.</Text>
        <Text style={s.label}>Read aloud</Text>
        <Choice
          label="Read aloud"
          value={v.readAloud === true ? 'on' : 'off'}
          onChange={(x) => void updateSettings({ readAloud: x === 'on' })}
          items={[
            { id: 'on', label: 'On' },
            { id: 'off', label: 'Off' },
          ]}
        />
        <Text style={s.hint}>Says each explanation while you step through a review.</Text>
        <Text style={s.label}>Game summaries</Text>
        <Choice
          label="Game summaries"
          value={v.summaries === false ? 'off' : 'on'}
          onChange={(x) => void updateSettings({ summaries: x === 'on' })}
          items={[
            { id: 'on', label: 'On' },
            { id: 'off', label: 'Off' },
          ]}
        />
        <Text style={s.hint}>When you’re signed in, an AI model tells how each game went in a few lines. It gets the moves and Margin’s findings, never names. Off, or signed out, Margin writes them itself.</Text>
        <Text style={s.label}>Piece sounds</Text>
        <Choice
          label="Piece sounds"
          value={v.sound === false ? 'off' : 'on'}
          onChange={(x) => {
            void updateSettings({ sound: x === 'on' }).then(() => playSound('move'));
          }}
          items={[
            { id: 'on', label: 'On' },
            { id: 'off', label: 'Off' },
          ]}
        />
        <ReportsBlock />
      </Section>
      <Rule />
      <Section title="Training">
        <Text style={s.label}>Weekly goal</Text>
        <Choice
          label="Weekly goal"
          value={String(training.weeklyGoal)}
          onChange={(n) => training.set({ weeklyGoal: Number(n) })}
          items={['3', '4', '5', '7'].map((n) => ({ id: n, label: `${n} days` }))}
        />
        <Text style={s.hint}>A day counts after four puzzles of its session.</Text>
        <View style={s.switchRow}>
          <View style={s.grow}>
            <Text style={s.label}>Review new games</Text>
            <Text style={s.hint}>When you open Puzzles, fetch your latest chess.com games and review the newest three, so training uses what you just played.</Text>
          </View>
          <Switch value={training.newGames} onValueChange={(on) => training.set({ newGames: on })} trackColor={{ true: color.text2, false: color.raised }} thumbColor={color.text} />
        </View>
      </Section>
      <Rule />
      <Section title="Board">
        <Text style={s.label}>Colours</Text>
        <Choice
          label="Board colours"
          value={(v.boardTheme as BoardThemeId) ?? 'green'}
          onChange={(t) => void updateSettings({ boardTheme: t })}
          items={BOARD_THEME_IDS.map((id) => ({ id, label: id.charAt(0).toUpperCase() + id.slice(1) }))}
        />
        <Text style={s.label}>Pieces</Text>
        <Choice label="Pieces" value={(v.pieceSet as PieceSetId) ?? 'margin'} onChange={(p) => void updateSettings({ pieceSet: p })} items={PIECE_SETS.map((p) => ({ id: p.id, label: p.label }))} />
      </Section>
    </ScrollView>
    </SafeAreaView>
  );
}

const PHASE_WORD = { opening: 'the opening', middlegame: 'the middlegame', endgame: 'the endgame' } as const;

/** Your play at a glance: puzzle rating, accuracy over your reviewed games, where your mistakes come; then the screens that go deeper. */
function YouSection() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const username = useSettings((st) => st.values.chesscomUsername as string | undefined);
  const rating = useStoreQuery((st) => loadRating(st), [], ['meta']);
  const stats = useStoreQuery(async (st) => youStats(await st.summaries()), [], ['game_summary']);
  const change = stats?.recent !== undefined && stats.before !== undefined ? stats.recent - stats.before : undefined;
  return (
    <View style={s.you}>
      <Text style={s.hint}>{username ? `${username} on chess.com` : 'Add your chess.com username when you import games, and your own games show here.'}</Text>
      <View style={s.figures}>
        <View style={s.figure}>
          <Text style={s.figureLabel}>Accuracy</Text>
          <Text style={s.figureValue}>{stats?.recent !== undefined ? formatPct(stats.recent) : '–'}</Text>
          <Text style={s.figureSub}>
            {stats?.recent === undefined
              ? 'No reviewed games yet'
              : change !== undefined
                ? `${change >= 0 ? '+' : '−'}${formatPct(Math.abs(change))} vs the ${stats.window} before`
                : `last ${Math.min(stats.window, stats.reviewed)} games`}
          </Text>
        </View>
        <View style={s.figure}>
          <Text style={s.figureLabel}>Puzzle rating</Text>
          <Text style={s.figureValue}>{rating ? Math.round(rating.rating) : '–'}</Text>
          <Text style={s.figureSub}>{rating ? `≈ chess.com ${puzzleToChesscom(rating.rating)}` : ''}</Text>
        </View>
      </View>
      {stats && stats.trend.length > 2 && (
        <RatingChart points={stats.trend.map((t) => ({ at: t.at, rating: t.accuracy }))} label="Your accuracy, game by game" step={25} min={0} max={100} />
      )}
      {stats?.errorPhase && (
        <Text style={s.insight}>
          {stats.errorPhase.count} of your last {stats.errorPhase.total} mistakes came in {PHASE_WORD[stats.errorPhase.phase]}.
        </Text>
      )}
      <View style={s.links}>
        <LinkRow label="Patterns" detail="What keeps coming back" onPress={() => nav.navigate('Patterns')} />
        <LinkRow label="Puzzle progress" detail="Rating and blind spots" onPress={() => nav.navigate('PuzzleProgress')} />
        <LinkRow label="Studies" onPress={() => nav.navigate('Studies')} />
        <LinkRow label="Import games" onPress={() => nav.navigate('Import')} />
      </View>
    </View>
  );
}

function LinkRow({ label, detail, onPress }: { label: string; detail?: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.link, pressed && s.linkPressed]}>
      <Text style={s.linkLabel}>{label}</Text>
      {detail ? <Text style={s.linkDetail}>{detail}</Text> : null}
      <View style={s.grow} />
      <Icon name="next" color={color.text3} size={18} />
    </Pressable>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.h}>{title}</Text>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  you: { gap: space(4), paddingHorizontal: space(5), paddingTop: space(3), paddingBottom: space(6) },
  figures: { flexDirection: 'row', gap: space(4) },
  figure: { flex: 1, gap: 2 },
  figureLabel: { fontFamily: font.sans, fontSize: 13, color: color.text2 },
  figureValue: { fontFamily: font.serif, fontSize: 40, lineHeight: 46, color: color.text, fontVariant: ['tabular-nums'] },
  figureSub: { fontFamily: font.sans, fontSize: 12, lineHeight: 16, color: color.text3 },
  insight: { fontFamily: font.serif, fontSize: 18, lineHeight: 25, color: color.text },
  links: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule },
  link: { height: 48, flexDirection: 'row', alignItems: 'center', gap: space(3), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.rule },
  linkPressed: { backgroundColor: color.surface },
  linkLabel: { fontFamily: font.sansMedium, fontSize: 16, color: color.text },
  linkDetail: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  root: { flex: 1, backgroundColor: color.bg },
  body: { paddingBottom: space(16) },
  title: { fontFamily: font.serifMedium, fontSize: 34, color: color.text, paddingHorizontal: space(5), paddingTop: space(2) },
  section: { paddingHorizontal: space(5), paddingVertical: space(6), gap: space(3) },
  h: { fontFamily: font.serifMedium, fontSize: 22, color: color.text, marginBottom: space(1) },
  label: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  hint: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), marginTop: space(2) },
  grow: { flex: 1, gap: space(1) },
});
