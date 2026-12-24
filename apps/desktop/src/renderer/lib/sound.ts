import type { MoveSound } from '@margin/app/lib/moveSound';
import capture from '@margin/app/sounds/capture.wav';
import castle from '@margin/app/sounds/castle.wav';
import check from '@margin/app/sounds/check.wav';
import end from '@margin/app/sounds/end.wav';
import move from '@margin/app/sounds/move.wav';

/** Pieces are recordings of real ones (packages/app/sounds); right and wrong are plain tones. */
export type SoundKind = MoveSound | 'correct' | 'wrong';

const FILES: Record<MoveSound, string> = { move, capture, castle, check, end };

let ctx: AudioContext | null = null;
const buffers = new Map<MoveSound, Promise<AudioBuffer>>();

function audio(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** A data URL in a build (electron.vite.config.ts), a plain one from the dev server. */
async function decode(ac: AudioContext, url: string): Promise<AudioBuffer> {
  const bytes = url.startsWith('data:') ? Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0)).buffer : await (await fetch(url)).arrayBuffer();
  return ac.decodeAudioData(bytes);
}

async function sample(ac: AudioContext, kind: MoveSound): Promise<void> {
  if (!buffers.has(kind)) buffers.set(kind, decode(ac, FILES[kind]));
  const src = ac.createBufferSource();
  src.buffer = await buffers.get(kind)!;
  src.connect(ac.destination);
  src.start();
}

function tone(ac: AudioContext, at: number, freq: number, dur: number, gain: number) {
  const osc = ac.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = freq;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

export async function play(kind: SoundKind): Promise<void> {
  try {
    const ac = audio();
    const t = ac.currentTime + 0.005;
    if (kind === 'correct') {
      tone(ac, t, 659.25, 0.18, 0.1);
      tone(ac, t + 0.11, 987.77, 0.3, 0.1);
    } else if (kind === 'wrong') tone(ac, t, 220, 0.22, 0.08);
    else await sample(ac, kind);
  } catch (e) {
    // Audio is a nicety: the app goes on without it.
    console.warn('[sound]', e);
  }
}
