import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ENGINE_PRESETS, type EnginePreset } from '@margin/core/types';
import { BOARD_THEME_IDS, PIECE_SETS, type BoardThemeId, type PieceSetId } from '../../board';
import { Choice, Rule } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { updateSettings, useSettings } from '../../data/settings';
import { AccountSection } from './AccountSection';

const PRESET_HINT: Record<EnginePreset, string> = {
  fast: 'Quickest, 300,000 positions searched per move',
  balanced: 'The desktop default, a million positions per move',
  deep: 'Slowest and most thorough, three million positions per move',
};

export function SettingsScreen() {
  const v = useSettings((s) => s.values);
  const preset = (v.enginePreset as EnginePreset) ?? 'fast';
  return (
    <SafeAreaView style={s.root} edges={['top']}>
    <ScrollView style={s.root} contentContainerStyle={s.body}>
      <Text style={s.title}>Settings</Text>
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
        <View style={s.switchRow}>
          <View style={s.grow}>
            <Text style={s.label}>Grade by rating</Text>
            <Text style={s.hint}>Judge each move against how players of that rating convert positions.</Text>
          </View>
          <Switch value={v.ratingAware !== false} onValueChange={(on) => void updateSettings({ ratingAware: on })} trackColor={{ true: color.text2, false: color.raised }} thumbColor={color.text} />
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
  body: { paddingBottom: space(16) },
  title: { fontFamily: font.serifMedium, fontSize: 30, color: color.text, paddingHorizontal: space(4), paddingTop: space(2) },
  section: { paddingHorizontal: space(4), paddingVertical: space(6), gap: space(3) },
  h: { fontFamily: font.serifMedium, fontSize: 22, color: color.text, marginBottom: space(1) },
  label: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  hint: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), marginTop: space(2) },
  grow: { flex: 1, gap: space(1) },
});
