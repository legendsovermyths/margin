import Svg, { Path } from 'react-native-svg';

// Line icons in the desktop's style: 24-unit grid, 1.75 stroke, round caps, one colour.
const PATHS = {
  games: 'M6 3.5h12v17H6z M9.5 8h5 M9.5 12h5 M9.5 16h3',
  tactics: 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17 M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7 M12 3.5v3 M12 17.5v3 M3.5 12h3 M17.5 12h3',
  analysis: 'M4 4h16v16H4z M4 12h16 M12 4v16 M8 4v16 M16 4v16 M4 8h16 M4 16h16',
  settings: 'M4 7h9 M17 7h3 M15 5v4 M4 17h3 M11 17h9 M9 15v4 M4 12h13 M19.5 12h0.5',
  first: 'M17 18l-6-6 6-6M7 6v12',
  prev: 'M15 18l-6-6 6-6',
  next: 'M9 18l6-6-6-6',
  last: 'M7 18l6-6-6-6M17 6v12',
  flip: 'M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  back: 'M15 18l-6-6 6-6',
  share: 'M12 3.5v11 M8 7.5l4-4 4 4 M6 11.5v8h12v-8',
  more: 'M5 12h0.01 M12 12h0.01 M19 12h0.01',
  idea: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  retry: 'M4 12a8 8 0 1 0 2.3-5.7 M4 4v4h4',
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14 M20 20l-4-4',
  pencil: 'M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5 4 20Z M13.5 7l3 3',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, color, size = 20 }: { name: IconName; color: string; size?: number }) {
  const dots = name === 'more';
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={PATHS[name]} stroke={color} strokeWidth={dots ? 3 : 1.75} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
