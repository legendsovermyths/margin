export type MoveSound = 'move' | 'capture' | 'castle' | 'check' | 'end';

/** What a move sounds like, from how it is written. */
export function moveSound(san: string): MoveSound {
  if (san.includes('#')) return 'end';
  if (san.includes('+')) return 'check';
  if (san.startsWith('O-O')) return 'castle';
  return san.includes('x') ? 'capture' : 'move';
}
