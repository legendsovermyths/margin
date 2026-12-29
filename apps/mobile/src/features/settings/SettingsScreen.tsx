import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { playSound } from '../../lib/sound';
import { LEVELS, readLevel } from '@margin/core/level/rating';
import { ENGINE_PRESETS, type EnginePreset } from '@margin/core/types';
import { BOARD_THEME_IDS, PIECE_SETS, type BoardThemeId, type PieceSetId } from '../../board';
import { Choice, Rule } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { updateSettings, useSettings } from '../../data/settings';
import { AccountSection } from './AccountSection';
import { ReportsBlock } from './ReportsBlock';
import { STOPS, readStop } from '@margin/core/guide/guide';
import { setNotify } from '../you/notify';
import { showMessage } from '../../design/sheet';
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
    <ScrollView style={s.root} contentContainerStyle={s.body} testID="settings">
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
        <Text style={s.hint}>When you’re signed in, an AI model tells how each game went in a few lines. It gets what Margin found, never the moves or names. Off, or signed out, Margin writes them itself.</Text>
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
      <Section title="Notifications">
        <View style={s.switchRow}>
          <View style={s.grow}>
            <Text style={s.label}>New milestones</Text>
            <Text style={s.hint}>Looks for new chess.com games while Margin is closed, and tells you of a new highest rating or a long streak. iOS decides when, so it can come hours later.</Text>
          </View>
          <Switch
            testID="notify"
            value={v.notifyMilestones === true}
            onValueChange={(on) => void setNotify(on).then((blocked) => {
              if (blocked === 'notifications') showMessage({ title: 'Notifications are off for Margin', message: 'Allow them in the Settings app, under Notifications.' });
              if (blocked === 'background') showMessage({ title: 'Margin can’t look while it’s closed', message: 'Turn on Background App Refresh in the Settings app, under General.' });
            })}
            trackColor={{ true: color.text2, false: color.raised }}
            thumbColor={color.text}
          />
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
  root: { flex: 1, backgroundColor: color.bg },
  body: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingBottom: space(16) },
  section: { paddingHorizontal: space(5), paddingVertical: space(6), gap: space(3) },
  h: { fontFamily: font.serifMedium, fontSize: 22, color: color.text, marginBottom: space(1) },
  label: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  hint: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), marginTop: space(2) },
  grow: { flex: 1, gap: space(1) },
});
