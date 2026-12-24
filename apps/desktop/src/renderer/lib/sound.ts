import captureWav from '../assets/sounds/capture.wav';
import moveWav from '../assets/sounds/move.wav';
import type { Ply } from '@margin/core/types';

/**
 * Piece sounds are recordings of real pieces on a wooden board (see
 * assets/sounds/LICENSES.md); the few signals around them are plain tones.
 */
export type SoundKind = 'move' | 'capture' | 'castle' | 'check' | 'end' | 'correct' | 'wrong';

type Sample = 'move' | 'capture';

let ctx: AudioContext | null = null;
let samples: Promise<Record<Sample, AudioBuffer>> | null = null;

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

function load(ac: AudioContext): Promise<Record<Sample, AudioBuffer>> {
  samples ??= Promise.all([decode(ac, moveWav), decode(ac, captureWav)]).then(([move, capture]) => ({ move, capture }));
  return samples;
}

function piece(ac: AudioContext, buffer: AudioBuffer, at: number, { rate = 1, gain = 1 }: { rate?: number; gain?: number } = {}) {
  const src = ac.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  const g = ac.createGain();
  g.gain.value = gain;
  src.connect(g).connect(ac.destination);
  src.start(at);
}

function tone(ac: AudioContext, at: number, freq: number, dur: number, gain = 0.12) {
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
    const { move, capture } = await load(ac);
    const t = ac.currentTime + 0.005;
    switch (kind) {
      case 'move':
        piece(ac, move, t);
        break;
      case 'capture':
        piece(ac, capture, t);
        break;
      case 'castle':
        // King, then rook.
        piece(ac, move, t);
        piece(ac, move, t + 0.12, { rate: 0.92 });
        break;
      case 'check':
        // The piece lands, with a sharper tap right behind it.
        piece(ac, move, t);
        piece(ac, move, t + 0.07, { rate: 1.35, gain: 0.8 });
        break;
      case 'end':
        piece(ac, move, t);
        tone(ac, t + 0.08, 523.25, 0.5, 0.09);
        tone(ac, t + 0.2, 783.99, 0.7, 0.08);
        break;
      case 'correct':
        tone(ac, t, 659.25, 0.18, 0.1);
        tone(ac, t + 0.11, 987.77, 0.3, 0.1);
        break;
      case 'wrong':
        tone(ac, t, 220, 0.22, 0.08);
        break;
    }
  } catch (e) {
    // Audio is a nicety: the app goes on without it.
    console.warn('[sound]', e);
  }
}

export function soundFor(ply: Ply, isLast: boolean, gameOver: boolean): SoundKind {
  if (isLast && gameOver && ply.san.includes('#')) return 'end';
  if (ply.isCheck) return 'check';
  if (ply.isCastle) return 'castle';
  if (ply.isCapture) return 'capture';
  return 'move';
}
