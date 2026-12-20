import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import { Button, Choice, Rule, TextField } from '../../design/components';
import { color, font, space } from '../../design/tokens';
import { updateSettings, useSettings } from '../../data/settings';
import { importChessCom, importPgnText, type ImportReport } from './importer';

type Range = '3' | '12' | 'all';

function describe(r: ImportReport): string {
  const parts = [`${r.added} new ${r.added === 1 ? 'game' : 'games'}`];
  if (r.skipped) parts.push(`${r.skipped} skipped`);
  if (r.errors.length) parts.push(`${r.errors.length} with problems`);
  return parts.join(' · ');
}

/** Import from chess.com by username, or paste PGN. */
export function ImportScreen() {
  const nav = useNavigation();
  const saved = useSettings((s) => s.values.chesscomUsername as string | undefined);
  const [username, setUsername] = useState(saved ?? '');
  const [range, setRange] = useState<Range>('3');
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<string>();
  const [error, setError] = useState<string>();
  const [pgn, setPgn] = useState('');

  const run = async (fn: () => Promise<ImportReport>) => {
    setBusy(true);
    setError(undefined);
    try {
      const r = await fn();
      setLine(describe(r));
      if (r.added && !r.errors.length) setTimeout(() => nav.goBack(), 900);
    } catch (e) {
      setError((e as Error).message);
      setLine(undefined);
    } finally {
      setBusy(false);
    }
  };

  const fromChessCom = () => {
    const u = username.trim();
    if (!/^[A-Za-z0-9_-]{2,50}$/.test(u)) return setError('Enter a chess.com username');
    void run(async () => {
      if (saved !== u) await updateSettings({ chesscomUsername: u });
      return importChessCom(u, range === 'all' ? 10_000 : Number(range), (d, t, label) => setLine(`Fetching ${label} · ${Math.min(d + 1, t)} of ${t}`));
    });
  };

  const fromPgn = () =>
    void run(async () => {
      const r = await importPgnText(pgn, saved);
      if (!r.added && r.errors.length) throw new Error(r.errors[0]);
      setPgn('');
      return r;
    });

  return (
    <KeyboardAvoidingView behavior="padding" style={s.root}>
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        <Text style={s.h}>From chess.com</Text>
        <TextField accessibilityLabel="chess.com username" placeholder="Username" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} editable={!busy} returnKeyType="go" onSubmitEditing={fromChessCom} />
        <Choice
          label="Range"
          value={range}
          onChange={setRange}
          items={[
            { id: '3', label: '3 months' },
            { id: '12', label: '1 year' },
            { id: 'all', label: 'Everything' },
          ]}
        />
        <Button label={busy ? 'Importing' : 'Import games'} variant="primary" disabled={busy} onPress={fromChessCom} testID="import-chesscom" />
        {(line || error) && <Text style={[s.status, error && s.error]}>{error ?? line}</Text>}
        <Rule style={s.rule} />
        <Text style={s.h}>Paste PGN</Text>
        <TextField
          accessibilityLabel="PGN"
          mono
          multiline
          value={pgn}
          onChangeText={setPgn}
          placeholder={'[White "…"]\n[Black "…"]\n\n1. e4 e5 2. Nf3 Nc6 …'}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          style={s.pgn}
        />
        <Text style={s.hint}>One or many games. Clock comments like [%clk 0:02:58] are read for time analysis.</Text>
        <View style={s.row}>
          <Button label="Add to games" disabled={busy || !pgn.trim()} onPress={fromPgn} />
          <Button label="Paste" variant="quiet" onPress={() => void Clipboard.getStringAsync().then(setPgn)} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  body: { padding: space(4), gap: space(3), paddingBottom: space(12) },
  h: { fontFamily: font.serifMedium, fontSize: 20, color: color.text },
  status: { fontFamily: font.sans, fontSize: 14, color: color.text2, fontVariant: ['tabular-nums'] },
  error: { color: color.accentInk },
  rule: { marginVertical: space(3) },
  pgn: { height: 200, paddingTop: space(3), textAlignVertical: 'top', fontSize: 13, lineHeight: 18 },
  hint: { fontFamily: font.sans, fontSize: 13, lineHeight: 18, color: color.text3 },
  row: { flexDirection: 'row', gap: space(2) },
});
