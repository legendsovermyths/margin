import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { PuzzleBankInfo } from '@margin/app/puzzles/types';
import { LEVELS, THEMES, themeLabel, type ThemeGroup } from '@margin/core/trainer/puzzles';
import { Button, Choice, TextField } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import type { TrainerConfig } from './config';
import { Label, OptionRow, SwitchRow, Toggle } from './ui';

const GROUP_ORDER: ThemeGroup[] = ['Motifs', 'Mates', 'Phases', 'Endgames', 'Goals', 'Length', 'Origin'];

function levelDetail(l: (typeof LEVELS)[number]): string {
  return `≈ chess.com ${l.id === 'beginner' ? `< ${l.chesscom[1]}` : l.id === 'master' ? `${l.chesscom[0]}+` : `${l.chesscom[0]}–${l.chesscom[1]}`}`;
}

const thousands = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** What to train: the puzzle source, level, themes, rated and auto next (the desktop's setup panel). */
export function Setup({
  cfg,
  info,
  ownCount,
  matchCount,
  rating,
  themesOpen = false,
}: {
  cfg: TrainerConfig & { set(patch: Partial<TrainerConfig>): void };
  info?: PuzzleBankInfo;
  ownCount?: number;
  /** The rating window being trained (shown in the summary). */
  range: [number, number];
  matchCount?: number;
  /** Your puzzle rating, for the "Match my rating" window. */
  rating?: number;
  /** Always show the theme picker (in the sheet, where there is room). */
  themesOpen?: boolean;
}) {
  const [picking, setShowThemes] = useState(false);
  const showThemes = themesOpen || picking;
  const themesByGroup = useMemo(() => {
    const counts = new Map(info?.themes.map((t) => [t.id, t.count]) ?? []);
    return GROUP_ORDER.map((g) => ({ group: g, themes: THEMES.filter((t) => t.group === g && (counts.get(t.id) ?? 0) > 0).map((t) => ({ ...t, count: counts.get(t.id)! })) }));
  }, [info]);

  return (
    <View style={s.setup}>
      <View style={s.row}>
        <Label>Puzzles</Label>
        <Choice
          label="Puzzles"
          value={cfg.source}
          onChange={(source) => cfg.set({ source })}
          items={[
            { id: 'bank', label: `Puzzle set${info ? ` (${Math.round(info.count / 1000)}k)` : ''}` },
            { id: 'games', label: `From my games${ownCount !== undefined ? ` (${ownCount})` : ''}` },
          ]}
        />
      </View>

      {cfg.source === 'games' && <Text style={s.note}>Positions from your reviewed games where you played a Mistake, Blunder or Miss and one move was clearly best. Unrated.</Text>}

      {cfg.source === 'bank' && (
        <>
          <View style={s.row}>
            <Label>Level</Label>
            <View>
              <OptionRow label="Match my rating" detail={`${Math.round(rating ?? 1500) - 150}–${Math.round(rating ?? 1500) + 150}`} on={cfg.level === 'match'} onPress={() => cfg.set({ level: 'match' })} testID="level-match" />
              {LEVELS.map((l) => (
                <OptionRow key={l.id} label={l.label} detail={levelDetail(l)} on={cfg.level === l.id} onPress={() => cfg.set({ level: l.id })} testID={`level-${l.id}`} />
              ))}
              <OptionRow label="Custom" detail={cfg.level === 'custom' ? undefined : 'any range'} on={cfg.level === 'custom'} onPress={() => cfg.set({ level: 'custom' })} testID="level-custom">
                {cfg.level === 'custom' && <CustomRange value={cfg.custom} onChange={(custom) => cfg.set({ custom })} />}
              </OptionRow>
            </View>
          </View>

          <View style={s.row}>
            <View style={s.rowHead}>
              <Label>Themes</Label>
              {!themesOpen && <Button label={showThemes ? 'Done' : 'Choose themes'} variant="quiet" onPress={() => setShowThemes((v) => !v)} testID="choose-themes" />}
            </View>
            <View style={s.wrap}>
              <Toggle label="Any" on={cfg.themes.length === 0} onPress={() => cfg.set({ themes: [] })} />
              {!showThemes && cfg.themes.map((t) => <Toggle key={t} label={`${themeLabel(t)} ×`} on onPress={() => cfg.set({ themes: cfg.themes.filter((x) => x !== t) })} />)}
            </View>
            {showThemes &&
              themesByGroup.map(({ group, themes }) =>
                themes.length ? (
                  <View key={group} style={s.group}>
                    <Text style={s.groupTitle}>{group}</Text>
                    <View style={s.wrap}>
                      {themes.map((t) => {
                        const on = cfg.themes.includes(t.id);
                        return (
                          <Toggle
                            key={t.id}
                            testID={`theme-${t.id}`}
                            label={t.label}
                            count={thousands(t.count)}
                            on={on}
                            onPress={() => cfg.set({ themes: on ? cfg.themes.filter((x) => x !== t.id) : [...cfg.themes, t.id] })}
                          />
                        );
                      })}
                    </View>
                  </View>
                ) : null,
              )}
          </View>

          <View>
            <SwitchRow label="Rated" hint={cfg.rated ? undefined : 'Casual (unrated)'} value={cfg.rated} onChange={(rated) => cfg.set({ rated })} testID="rated" />
            <SwitchRow label="Auto next" value={cfg.autoNext} onChange={(autoNext) => cfg.set({ autoNext })} testID="auto-next" />
          </View>
          <Text style={s.count} testID="match-count">
            {matchCount === undefined ? ' ' : `${matchCount.toLocaleString('en-US')} puzzles match`}
          </Text>
        </>
      )}
    </View>
  );
}

type SetupProps = Parameters<typeof Setup>[0];

/** What is being trained, in one line; opens the full setup. */
export function setupSummary({ cfg, ownCount, range }: Pick<SetupProps, 'cfg' | 'ownCount' | 'range'>): string {
  if (cfg.source === 'games') return `From my games${ownCount !== undefined ? ` (${ownCount})` : ''} · unrated`;
  const level =
    cfg.level === 'match' ? `Match my rating ${range[0]}–${range[1]}` : cfg.level === 'custom' ? `Custom ${range[0]}–${range[1]}` : (LEVELS.find((l) => l.id === cfg.level)?.label ?? cfg.level);
  const themes = cfg.themes.length ? cfg.themes.map(themeLabel).join(', ') : 'any theme';
  return `${level} · ${themes} · ${cfg.rated ? 'rated' : 'casual (unrated)'}`;
}

/** On a phone the setup is a sheet: a summary row under the puzzle, the choices over it. */
export function SetupSheet(props: SetupProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable testID="open-setup" accessibilityRole="button" onPress={() => setOpen(true)} style={({ pressed }) => [s.summary, pressed && s.pressed]}>
        <View style={s.summaryMain}>
          <Label>Training</Label>
          <Text style={s.summaryText}>{setupSummary(props)}</Text>
          {props.cfg.source === 'bank' && props.matchCount !== undefined && <Text style={s.count}>{`${props.matchCount.toLocaleString('en-US')} puzzles match`}</Text>}
        </View>
        <Text style={s.change}>Change</Text>
      </Pressable>
      <Modal visible={open} presentationStyle="pageSheet" animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={s.sheet}>
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>What to train</Text>
            <Button label="Done" variant="quiet" onPress={() => setOpen(false)} testID="setup-done" />
          </View>
          <ScrollView contentContainerStyle={s.sheetBody} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            <Setup {...props} themesOpen />
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

function CustomRange({ value, onChange }: { value: [number, number]; onChange(v: [number, number]): void }) {
  // Edited as text so a field can be cleared while typing; numbers are stored as they change.
  const [lo, setLo] = useState(String(value[0]));
  const [hi, setHi] = useState(String(value[1]));
  return (
    <View style={s.custom}>
      <TextField
        mono
        style={s.customField}
        keyboardType="number-pad"
        value={lo}
        accessibilityLabel="Lowest puzzle rating"
        onChangeText={(t) => {
          setLo(t);
          onChange([Number(t) || 0, value[1]]);
        }}
      />
      <Text style={s.dash}>–</Text>
      <TextField
        mono
        style={s.customField}
        keyboardType="number-pad"
        value={hi}
        accessibilityLabel="Highest puzzle rating"
        onChangeText={(t) => {
          setHi(t);
          onChange([value[0], Number(t) || 0]);
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  setup: { gap: space(6) },
  row: { gap: space(2) },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginRight: -space(2), marginVertical: -space(2) },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space(4), rowGap: space(2) },
  group: { gap: space(2), marginTop: space(2) },
  groupTitle: { fontFamily: font.sans, fontSize: 12, color: color.text3 },
  note: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  count: { fontFamily: font.mono, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  custom: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginTop: space(2) },
  customField: { width: 96, height: 40, fontVariant: ['tabular-nums'] },
  dash: { fontFamily: font.mono, color: color.text3 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(1) },
  pressed: { opacity: 0.7 },
  summaryMain: { flex: 1, gap: space(1) },
  summaryText: { fontFamily: font.sans, fontSize: 15, lineHeight: 21, color: color.text },
  change: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  sheet: { flex: 1, backgroundColor: color.bg },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: space(4), paddingRight: space(2), paddingTop: space(4), paddingBottom: space(2) },
  sheetTitle: { fontFamily: font.serifMedium, fontSize: 24, color: color.text },
  sheetBody: { paddingHorizontal: space(4), paddingTop: space(2), paddingBottom: space(16) },
});
