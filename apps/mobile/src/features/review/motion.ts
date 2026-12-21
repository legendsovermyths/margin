import { Easing } from 'react-native-reanimated';

/** The one easing the Review screen uses (the board's): quick out, no overshoot. */
export const EASE = Easing.bezier(0.22, 1, 0.36, 1);
export const DURATION = { short: 180 } as const;
