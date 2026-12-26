import { StyleSheet, Text, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Button } from '../../design/components';
import { confirm, showMessage } from '../../design/sheet';
import { color, font, space } from '../../design/tokens';
import { useStoreQuery } from '../../data/hooks';
import { clearReports, loadReports } from '../../data/reports';
import { useSync } from '../../sync';

/** Moves marked "This looks wrong": share them as a file, or clear them. */
export function ReportsBlock() {
  const reports = useStoreQuery(() => loadReports(), [], ['meta']);
  const signedIn = useSync((s) => !!s.user);
  const n = reports?.length ?? 0;
  if (!n) return null;
  const share = async () => {
    const file = new File(Paths.cache, 'margin-reports.json');
    file.create({ overwrite: true });
    await file.write(JSON.stringify(reports, null, 2));
    await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Share your reports' });
  };
  return (
    <>
      <Text style={s.label}>Reports</Text>
      <Text style={s.hint}>{n === 1 ? 'One move' : `${n} moves`} you marked as wrong. The file holds the positions, what Margin said and your notes. {signedIn ? 'They’re kept in your account too, so they can be looked into.' : 'Sign in to keep them in your account too.'}</Text>
      <View style={s.row}>
        <Button label="Share" onPress={() => void share().catch((e: Error) => showMessage({ title: 'Could not share the reports', message: e.message }))} />
        <Button label="Clear" onPress={() => void confirm({ title: 'Clear your reports?', confirmLabel: 'Clear', destructive: true }).then((ok) => (ok ? clearReports() : undefined))} />
      </View>
    </>
  );
}

const s = StyleSheet.create({
  label: { fontFamily: font.sansMedium, fontSize: 15, color: color.text },
  hint: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  row: { flexDirection: 'row', gap: space(2) },
});
