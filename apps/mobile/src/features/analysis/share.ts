import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { pgnFileName } from './logic';

/** Hands a PGN to the share sheet as a .pgn file. */
export async function sharePgn(title: string, content: string): Promise<void> {
  const file = new File(Paths.cache, pgnFileName(title));
  file.create({ overwrite: true });
  await file.write(content);
  await Sharing.shareAsync(file.uri, { mimeType: 'application/x-chess-pgn', UTI: 'public.plain-text', dialogTitle: title });
}
