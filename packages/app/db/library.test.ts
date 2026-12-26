import { describe, expect, it } from 'vitest';
import { gameKey } from '@margin/core/chess/gameUrl';
import type { ArchivesResponse, MonthResponse } from '@margin/core/net/types';
import type { ChessComGame } from '@margin/core/types';
import { nodeSqlDb } from './nodeSql';
import { SqlStore } from './sqlStore';
import { mergeDuplicates } from '../library/duplicates';
import { describeImport, importChessCom, importPgnText, type ImportDeps } from '../library/importer';

const LINK = 'https://www.chess.com/game/live/190744389470';
const pasted = (moves: string) => `[Event "?"]\n[Site "Chess.com"]\n[White "me"]\n[Black "you"]\n[Result "1-0"]\n[Link "${LINK}"]\n\n${moves} 1-0`;
const MOVES = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6';
const fetched = { url: LINK, uuid: 'd406c216', pgn: `[Event "Live Chess"]\n[White "me"]\n[Black "you"]\n[Result "1-0"]\n\n${MOVES} 1-0`, end_time: 1_798_192_611, rated: true, time_class: 'rapid', rules: 'chess' } as unknown as ChessComGame;

async function library(months: Record<string, MonthResponse>, listed: string[] = Object.keys(months)) {
  const store = await SqlStore.open(nodeSqlDb());
  const asked: string[] = [];
  const url = (m: string) => `https://api.chess.com/pub/player/me/games/${m}`;
  const deps: ImportDeps = {
    archives: async (): Promise<ArchivesResponse> => ({ status: 'ok', urls: listed.map(url) }),
    month: async (r) => {
      const m = r.url.slice(-7);
      asked.push(m);
      return months[m] ?? { status: 'ok', games: [] };
    },
    getArchive: (u) => store.getArchive(u),
    putArchive: (r) => store.putArchive(r),
    saveGames: (items) => store.saveGames(items),
    mergeDuplicates: () => mergeDuplicates(store),
  };
  return { store, deps, asked };
}
const DEC = Date.UTC(2026, 11, 26);

describe('games in the library twice', () => {
  it('keeps the fetched copy of a game that was pasted first, with its review, and tells the account', async () => {
    const { store, deps } = await library({ '2026/12': { status: 'ok', games: [fetched] } });
    expect(await importPgnText(deps, pasted(MOVES), 'me')).toMatchObject({ added: 1 });
    const old = (await store.allGames())[0]!;
    await store.annotationStore.save(old.id, 'summary', 4, 's', { gameId: old.id, plyCount: 6 });
    await store.markAnalysed(old.id, { gameId: old.id, plyCount: 6 } as never, 'fast');

    expect(await importChessCom(deps, 'me', 1, undefined, DEC)).toMatchObject({ added: 0 });
    const games = await store.allGames();
    expect(games.map((g) => g.id)).toEqual(['chesscom:d406c216']);
    expect(games[0]).toMatchObject({ analysedWith: 'fast', rated: true });
    expect((await store.annotations('chesscom:d406c216'))[0]!.data).toMatchObject({ gameId: 'chesscom:d406c216' });
    expect(await store.summaries()).toMatchObject([{ gameId: 'chesscom:d406c216', plyCount: 6 }]);
    const queued = (await store.outboxBatch(20)).map((o) => o.key);
    expect(queued).toEqual(expect.arrayContaining([`games:${old.id}`, `game_reviews:${old.id}`, 'games:chesscom:d406c216', 'game_reviews:chesscom:d406c216']));
  });
  it('does not add a pasted copy of a game that is already there', async () => {
    const { store, deps } = await library({ '2026/12': { status: 'ok', games: [fetched] } });
    await importChessCom(deps, 'me', 1, undefined, DEC);
    expect(await importPgnText(deps, pasted(MOVES), 'me')).toMatchObject({ added: 0, skipped: 1 });
    expect(await store.allGames()).toHaveLength(1);
  });
  it('leaves a pasted copy with other moves alone', async () => {
    const { store, deps } = await library({ '2026/12': { status: 'ok', games: [fetched] } });
    await importChessCom(deps, 'me', 1, undefined, DEC);
    expect(await importPgnText(deps, pasted('1. e4 e5 2. Nf3 Nc6 3. Bc4 a6'), 'me')).toMatchObject({ added: 1 });
    expect(await store.allGames()).toHaveLength(2);
  });
  it('knows a game by its address, however it is written', () => {
    expect(gameKey(LINK)).toBe('chesscom:live:190744389470');
    expect(gameKey('https://chess.com/game/190744389470?move=3')).toBe('chesscom:live:190744389470');
    expect(gameKey('https://www.chess.com/game/daily/190744389470')).toBe('chesscom:daily:190744389470');
    expect(gameKey('https://lichess.org/AbCd1234/black')).toBe(gameKey('https://lichess.org/AbCd1234wxyz'));
    expect(gameKey('https://lichess.org/study/AbCd1234')).toBeUndefined();
    expect(gameKey(undefined)).toBeUndefined();
  });
});

describe('fetching new games', () => {
  it('asks for the current month even when the list of months does not have it yet', async () => {
    const { deps, asked } = await library({ '2027/01': { status: 'ok', games: [fetched] } }, ['2026/11', '2026/12']);
    expect(await importChessCom(deps, 'me', 1, undefined, Date.UTC(2027, 0, 1, 9))).toMatchObject({ added: 1 });
    expect(asked).toEqual(['2027/01', '2026/12']);
  });
  it('says what went wrong with a month, and that nothing newer is there', async () => {
    const failing = await library({ '2026/12': { status: 'error', message: 'Network error' } });
    const r = await importChessCom(failing.deps, 'me', 1, undefined, DEC);
    expect(describeImport(r)).toBe('0 new games · 2026/12: Network error');
    const same = await library({ '2026/12': { status: 'not-modified' } });
    expect(describeImport(await importChessCom(same.deps, 'me', 1, undefined, DEC))).toBe('No newer games yet');
  });
});
