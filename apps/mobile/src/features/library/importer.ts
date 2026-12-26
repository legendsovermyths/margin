import { importChessCom as importFrom, importPgnText as importPgn, type ImportDeps } from '@margin/app/library/importer';
import { fetchArchives, fetchMonth } from '@margin/core/net/chesscom';
import { getStore } from '../../data/store';
import { mergeDuplicates } from '@margin/app/library/duplicates';

export { describeImport, type ImportReport } from '@margin/app/library/importer';

const deps: ImportDeps = {
  archives: fetchArchives,
  month: (req) => fetchMonth(req.url, req.etag),
  getArchive: async (url) => (await getStore()).getArchive(url),
  putArchive: async (row) => (await getStore()).putArchive(row),
  saveGames: async (items) => (await getStore()).saveGames(items),
  mergeDuplicates: async () => mergeDuplicates(await getStore()),
};

export const importChessCom = (username: string, months: number, onProgress?: (done: number, total: number, label: string) => void) =>
  importFrom(deps, username, months, onProgress);

export const importPgnText = (text: string, myUsername?: string) => importPgn(deps, text, myUsername);
