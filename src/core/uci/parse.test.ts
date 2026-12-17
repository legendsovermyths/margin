import { describe, expect, it } from 'vitest';
import { MATED_CP, SearchCollector, parseBestMove, parseIdName, parseInfoLine, toWhiteLine } from './parse';

describe('parseInfoLine', () => {
  it('parses a full multipv line with wdl', () => {
    const i = parseInfoLine(
      'info depth 22 seldepth 31 multipv 2 score cp -35 wdl 120 700 180 nodes 1500000 nps 2100000 hashfull 412 tbhits 0 time 714 pv e7e5 g1f3 b8c6',
    );
    expect(i).toEqual({
      depth: 22,
      seldepth: 31,
      multipv: 2,
      cp: -35,
      wdl: [120, 700, 180],
      nodes: 1_500_000,
      nps: 2_100_000,
      timeMs: 714,
      pv: ['e7e5', 'g1f3', 'b8c6'],
    });
  });
  it('parses mate scores and bounds', () => {
    expect(parseInfoLine('info depth 5 score mate -3 pv a1a2')).toMatchObject({ mate: -3, multipv: 1 });
    expect(parseInfoLine('info depth 9 score cp 20 lowerbound nodes 10 pv e2e4')).toMatchObject({ cp: 20, bound: 'lower' });
    expect(parseInfoLine('info depth 9 score cp 20 upperbound pv e2e4')).toMatchObject({ bound: 'upper' });
  });
  it('ignores non-score lines', () => {
    expect(parseInfoLine('info string NNUE evaluation using nn-1.nnue')).toBeNull();
    expect(parseInfoLine('info depth 10 currmove e2e4 currmovenumber 1')).toBeNull();
    expect(parseInfoLine('bestmove e2e4')).toBeNull();
  });
});

describe('toWhiteLine', () => {
  it('flips scores and wdl for black to move', () => {
    const i = parseInfoLine('info depth 10 score cp 50 wdl 300 600 100 pv e7e5')!;
    expect(toWhiteLine(i, 'w')).toMatchObject({ cpWhite: 50, wdlWhite: [300, 600, 100] });
    expect(toWhiteLine(i, 'b')).toMatchObject({ cpWhite: -50, wdlWhite: [100, 600, 300] });
  });
  it('flips mate scores', () => {
    const i = parseInfoLine('info depth 10 score mate 2 pv d8h4')!;
    expect(toWhiteLine(i, 'b').mateWhite).toBe(-2);
    expect(toWhiteLine(i, 'w').mateWhite).toBe(2);
  });
  it('maps mate 0 to a decisive sentinel against the side to move', () => {
    const i = parseInfoLine('info depth 0 score mate 0 pv x')!;
    expect(toWhiteLine(i, 'w').cpWhite).toBe(-MATED_CP);
    expect(toWhiteLine(i, 'b').cpWhite).toBe(MATED_CP);
  });
});

describe('SearchCollector', () => {
  it('keeps the latest exact line per multipv and ignores bounds', () => {
    const c = new SearchCollector('b');
    c.push('info depth 10 multipv 1 score cp 10 pv e7e5');
    c.push('info depth 10 multipv 2 score cp 5 pv c7c5');
    c.push('info depth 11 multipv 1 score cp 80 lowerbound pv d7d5');
    c.push('info depth 11 multipv 1 score cp 15 pv e7e6');
    c.push('info depth 11 multipv 2 score cp 2 pv c7c5 g1f3');
    c.push('info depth 9 multipv 2 score cp 999 pv a7a6');
    const ev = c.finish({ engine: 'stockfish', version: '17', limits: { nodes: 1 }, multipv: 2 });
    expect(ev.depth).toBe(11);
    expect(ev.lines).toEqual([
      { rank: 1, cpWhite: -15, pvUci: ['e7e6'] },
      { rank: 2, cpWhite: -2, pvUci: ['c7c5', 'g1f3'] },
    ]);
  });
  it('drops stale multipv lines from much shallower depths', () => {
    const c = new SearchCollector('w');
    c.push('info depth 3 multipv 2 score cp 1 pv a2a3');
    c.push('info depth 20 multipv 1 score cp 30 pv e2e4');
    expect(c.finish({ engine: 's', version: '1', limits: {}, multipv: 2 }).lines).toHaveLength(1);
  });
});

describe('misc', () => {
  it('parses bestmove and id name', () => {
    expect(parseBestMove('bestmove e2e4 ponder e7e5')).toEqual({ best: 'e2e4', ponder: 'e7e5' });
    expect(parseBestMove('bestmove (none)')).toEqual({ best: null, ponder: undefined });
    expect(parseIdName('id name Stockfish 17.1')).toEqual({ name: 'Stockfish 17.1', version: '17.1' });
    expect(parseIdName('id name Stockfish dev-20240101-abc')).toEqual({ name: 'Stockfish dev-20240101-abc', version: '20240101' });
  });
});
