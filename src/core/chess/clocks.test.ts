import { describe, expect, it } from 'vitest';
import { clockFromComment, parseClock, parseTimeControl, timeClassOf, timeSpent } from './clocks';

describe('parseTimeControl', () => {
  it('parses base+increment', () => {
    expect(parseTimeControl('180+2')).toMatchObject({ baseSec: 180, incSec: 2 });
    expect(parseTimeControl('600')).toMatchObject({ baseSec: 600, incSec: 0 });
  });
  it('parses daily', () => {
    expect(parseTimeControl('1/86400')).toMatchObject({ dailySec: 86400 });
    expect(timeClassOf(parseTimeControl('1/86400'))).toBe('daily');
  });
  it('handles unknown and multi-stage', () => {
    expect(parseTimeControl('-')).toMatchObject({ baseSec: 0, incSec: 0 });
    expect(parseTimeControl(undefined)).toMatchObject({ baseSec: 0 });
    expect(parseTimeControl('40/7200:3600')).toMatchObject({ baseSec: 7200, incSec: 0 });
  });
  it('classifies time classes', () => {
    expect(timeClassOf(parseTimeControl('60'))).toBe('bullet');
    expect(timeClassOf(parseTimeControl('120+1'))).toBe('bullet');
    expect(timeClassOf(parseTimeControl('180'))).toBe('blitz');
    expect(timeClassOf(parseTimeControl('180+2'))).toBe('blitz');
    expect(timeClassOf(parseTimeControl('600'))).toBe('rapid');
    expect(timeClassOf(parseTimeControl('1800'))).toBe('classical');
  });
});

describe('clock parsing', () => {
  it('parses h:mm:ss.f and m:ss', () => {
    expect(parseClock('0:02:58.9')).toBe(178_900);
    expect(parseClock('1:00:00')).toBe(3_600_000);
    expect(parseClock('2:05')).toBe(125_000);
    expect(parseClock('nonsense')).toBeUndefined();
  });
  it('extracts %clk from a comment', () => {
    expect(clockFromComment('[%clk 0:00:24.5]')).toBe(24_500);
    expect(clockFromComment('foo [%eval 0.3] [%clk 0:01:00] bar')).toBe(60_000);
    expect(clockFromComment('no clock')).toBeUndefined();
  });
});

describe('timeSpent', () => {
  it('uses base for first move and adds increment', () => {
    const tc = parseTimeControl('180+1');
    // w: 180 -> 178.9, b: 180 -> 165.4, w: 178.9 -> 176.6
    const spent = timeSpent([178_900, 165_400, 176_600], tc);
    expect(spent).toEqual([2_100, 15_600, 3_300]);
  });
  it('never returns negative values', () => {
    const tc = parseTimeControl('60+5');
    expect(timeSpent([63_000], tc)).toEqual([2_000]);
    expect(timeSpent([70_000], tc)).toEqual([0]);
  });
  it('handles missing clocks and daily games', () => {
    const tc = parseTimeControl('300');
    expect(timeSpent([undefined, 290_000, 280_000], tc)).toEqual([undefined, 10_000, undefined]);
    expect(timeSpent([1, 2], parseTimeControl('1/86400'))).toEqual([undefined, undefined]);
  });
  it('respects black moving first', () => {
    const tc = parseTimeControl('60');
    expect(timeSpent([55_000, 50_000], tc, 'b')).toEqual([5_000, 10_000]);
  });
});
