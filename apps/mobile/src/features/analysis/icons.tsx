import Svg, { Path } from 'react-native-svg';

// The board's own icons, drawn like design/icons.tsx: 24-unit grid, 1.75 stroke, round caps, one colour.
const PATHS = {
  pencil: 'M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5 4 20Z M13.5 7l3 3',
  studies: 'M5 4.5h9.5a2 2 0 0 1 2 2v13H7a2 2 0 0 1-2-2z M5 17.5a2 2 0 0 1 2-2h9.5 M19 7v13.5 M8.5 8.5h5',
  trash: 'M5 7h14 M10 7V4.5h4V7 M7 7l1 13h8l1-13 M10.5 10.5v6 M13.5 10.5v6',
  chevron: 'M9 6l6 6-6 6',
  annotate: 'M4.5 5.5h15v10h-8l-4.5 3.5v-3.5h-2.5z M9 9h6 M9 12h4',
} as const;

export type AnalysisIconName = keyof typeof PATHS;

export function AIcon({ name, color, size = 20 }: { name: AnalysisIconName; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={PATHS[name]} stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
