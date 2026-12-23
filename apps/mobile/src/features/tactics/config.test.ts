import { DEFAULT_CONFIG, patchConfig, readConfig } from './config';

describe('tactics config', () => {
  it('reads the desktop config as it is synced', () => {
    const desktop = { mode: 'games', level: 'advanced', custom: [1000, 1400], themes: ['fork', 'pin'], rated: false, autoNext: true, rushKind: '5', rushTheme: 'pin', setSize: 50, weeklyGoal: 5, newGames: false };
    expect(readConfig(desktop)).toEqual(desktop);
  });

  it('falls back to the defaults for missing or malformed fields', () => {
    expect(readConfig(undefined)).toEqual(DEFAULT_CONFIG);
    expect(readConfig({ mode: 'web', rushKind: '9', custom: [1200], themes: ['fork', 3], rated: 'yes', level: 'expert', weeklyGoal: '5' })).toEqual({ ...DEFAULT_CONFIG, themes: ['fork'], level: 'expert' });
  });

  it('writes the whole config with the patch, keeping fields from other devices', () => {
    expect(patchConfig({ level: 'novice', future: 1 }, { themes: ['mateIn2'] })).toEqual({ ...DEFAULT_CONFIG, level: 'novice', themes: ['mateIn2'], future: 1 });
  });
});
