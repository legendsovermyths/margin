// The Study palette and type from the desktop's tokens.css: one neutral ramp,
// one accent, colour otherwise reserved for the board, graph and move glyphs.

export const color = {
  bg: '#15161A',
  bgDeep: '#111215',
  surface: '#1D1F24',
  raised: '#24262C',
  text: '#E7E5DF',
  text2: '#A9A69E',
  text3: '#85827B',
  rule: 'rgba(231,229,223,0.08)',
  ruleStrong: 'rgba(231,229,223,0.14)',
  accent: '#C2564F',
  accentInk: '#D9726B',
  accentSoft: 'rgba(194,86,79,0.16)',
  primary: '#E7E5DF',
  onPrimary: '#15161A',
  positive: '#7FA650',
  negative: '#CA3431',
} as const;

export const font = {
  serif: 'Newsreader_400Regular',
  serifMedium: 'Newsreader_500Medium',
  sans: 'IBMPlexSans_400Regular',
  sansMedium: 'IBMPlexSans_500Medium',
  sansSemi: 'IBMPlexSans_600SemiBold',
  mono: 'IBMPlexMono_400Regular',
  monoMedium: 'IBMPlexMono_500Medium',
} as const;

/** 4 pt grid. */
export const space = (n: number) => n * 4;

export const radius = { control: 6, sheet: 12 } as const;
