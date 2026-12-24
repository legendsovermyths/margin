import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import type { MoveSound } from '@margin/app/lib/moveSound';
import { useSettings } from '../data/settings';

const FILES: Record<MoveSound, number> = {
  move: require('@margin/app/sounds/move.wav'),
  capture: require('@margin/app/sounds/capture.wav'),
  castle: require('@margin/app/sounds/castle.wav'),
  check: require('@margin/app/sounds/check.wav'),
  end: require('@margin/app/sounds/end.wav'),
};

/** Two players per sound, taken in turn, so quick moves don't cut each other off. They live as long as the app. */
const players = new Map<MoveSound, { each: AudioPlayer[]; next: number }>();
let ready: Promise<void> | undefined;

/** Piece sounds follow the silent switch and leave music playing. */
const prepare = () => (ready ??= setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {}));

/** Play a move, unless sounds are off in Settings. */
export async function playSound(kind: MoveSound): Promise<void> {
  if (useSettings.getState().values.sound === false) return;
  try {
    await prepare();
    let p = players.get(kind);
    if (!p) players.set(kind, (p = { each: [createAudioPlayer(FILES[kind]), createAudioPlayer(FILES[kind])], next: 0 }));
    const player = p.each[p.next]!;
    p.next = (p.next + 1) % p.each.length;
    await player.seekTo(0);
    player.play();
  } catch (e) {
    console.warn('[sound]', e);
  }
}
