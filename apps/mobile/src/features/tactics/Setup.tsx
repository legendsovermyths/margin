import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { PuzzleBankInfo } from '@margin/app/puzzles/types';
import { LEVELS, THEMES, matchRange, themeLabel, type RushKind, type ThemeGroup } from '@margin/core/trainer/puzzles';
import { RUSH_LABEL, RUSH_THEMES } from '@margin/core/trainer/rush';
import { SET_SIZES } from '@margin/core/trainer/sets';
import { MODES } from '@margin/app/trainer/practice';
import { Choice, TextField } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import type { TrainerConfig } from './config';
import { Label, OptionRow, SwitchRow, Toggle } from './ui';

const GROUP_ORDER: ThemeGroup[] = ['Motifs', 'Mates', 'Phases', 'Endgames', 'Goals', 'Length', 'Origin'];

function levelDetail(l: (typeof LEVELS)[number]): string {
  return `≈ chess.com ${l.id === 'beginner' ? `< ${l.chesscom[1]}` : l.id === 'master' ? `${l.chesscom[0]}+` : `${l.chesscom[0]}–${l.chesscom[1]}`}`;
}

const thousands = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** What to practise, and the choices that go with it (the desktop's Practice panel). */
export function Setup({
  cfg,
  info,
  due,
  matchCount,
  rating,
}: {
  cfg: TrainerConfig & { set(patch: Partial<TrainerConfig>): void };
  info?: PuzzleBankInfo;
  /** Missed puzzles that are due. */
  due?: number;
  matchCount?: number;
  /** Your puzzle rating, for the "Match my rating" window. */
  rating?: number;
}) {
  const themesByGroup = useMemo(() => {
    const counts = new Map(info?.themes.map((t) => [t.id, t.count]) ?? []);
    return GROUP_ORDER.map((g) => ({ group: g, themes: THEMES.filter((t) => t.group === g && (counts.get(t.id) ?? 0) > 0).map((t) => ({ ...t, count: counts.get(t.id)! })) }));
  }, [info]);

  return (
    <View style={s.setup}>
      <View>
        {MODES.map((m) => (
          <OptionRow
            key={m.id}
            testID={`mode-${m.id}`}
            label={m.label}
            about={m.about}
            detail={m.id === 'review' && due ? String(due) : undefined}
            on={cfg.mode === m.id}
            onPress={() => cfg.set({ mode: m.id })}
          />
        ))}
      </View>

      {cfg.mode === 'rush' && (
        <>
          <View style={s.row}>
            <Label>Time</Label>
            <Choice<RushKind> label="Time" value={cfg.rushKind} onChange={(rushKind) => cfg.set({ rushKind })} items={(['3', '5', 'open'] as const).map((id) => ({ id, label: RUSH_LABEL[id] }))} />
          </View>
          <View style={s.row}>
            <Label>Pattern</Label>
            <View style={s.wrap}>
              {['', ...RUSH_THEMES].map((t) => (
                <Toggle key={t} label={t ? themeLabel(t) : 'A mix'} on={cfg.rushTheme === t} onPress={() => cfg.set({ rushTheme: t })} />
              ))}
            </View>
          </View>
        </>
      )}

      {cfg.mode === 'set' && (
        <View style={s.row}>
          <Label>Puzzles in a new set</Label>
          <Choice label="Puzzles in a new set" value={String(cfg.setSize)} onChange={(n) => cfg.set({ setSize: Number(n) })} items={SET_SIZES.map((n) => ({ id: String(n), label: String(n) }))} />
        </View>
      )}

      {(cfg.mode === 'bank' || cfg.mode === 'set') && (
        <>
          <View style={s.row}>
            <Label>Level</Label>
            <View>
              <OptionRow label="Match my rating" detail={matchRange(rating ?? 1500).join('–')} on={cfg.level === 'match'} onPress={() => cfg.set({ level: 'match' })} testID="level-match" />
              {LEVELS.map((l) => (
                <OptionRow key={l.id} label={l.label} detail={levelDetail(l)} on={cfg.level === l.id} onPress={() => cfg.set({ level: l.id })} testID={`level-${l.id}`} />
              ))}
              <OptionRow label="Custom" detail={cfg.level === 'custom' ? undefined : 'any range'} on={cfg.level === 'custom'} onPress={() => cfg.set({ level: 'custom' })} testID="level-custom">
                {cfg.level === 'custom' && <CustomRange value={cfg.custom} onChange={(custom) => cfg.set({ custom })} />}
              </OptionRow>
            </View>
          </View>

          <View style={s.row}>
            <Label>Themes</Label>
            <View style={s.wrap}>
              <Toggle label="Any" on={cfg.themes.length === 0} onPress={() => cfg.set({ themes: [] })} />
            </View>
            {themesByGroup.map(({ group, themes }) =>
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

          {cfg.mode === 'bank' && (
            <View>
              <SwitchRow label="Rated" hint={cfg.rated ? undefined : 'Casual (unrated)'} value={cfg.rated} onChange={(rated) => cfg.set({ rated })} testID="rated" />
              <SwitchRow label="Auto next" value={cfg.autoNext} onChange={(autoNext) => cfg.set({ autoNext })} testID="auto-next" />
            </View>
          )}
          <Text style={s.count} testID="match-count">
            {matchCount === undefined ? ' ' : `${matchCount.toLocaleString('en-US')} puzzles match`}
          </Text>
        </>
      )}
    </View>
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
  wrap: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space(4), rowGap: space(2) },
  group: { gap: space(2), marginTop: space(2) },
  groupTitle: { fontFamily: font.sans, fontSize: 12, color: color.text3 },
  count: { fontFamily: font.mono, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  custom: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginTop: space(2) },
  customField: { width: 96, height: 40, fontVariant: ['tabular-nums'] },
  dash: { fontFamily: font.mono, color: color.text3 },
});
