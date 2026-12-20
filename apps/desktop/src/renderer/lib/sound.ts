import type { Ply } from '@margin/core/types';

/**
 * Board sounds synthesised with Web Audio (no sample files): a short filtered
 * noise click plus a low body thump, shaped like a wooden piece on a board.
 */
export type SoundKind = 'move' | 'capture' | 'castle' | 'check' | 'end' | 'correct' | 'wrong';

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

function audio(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function noiseBuffer(ac: AudioContext): AudioBuffer {
  if (noise) return noise;
  const len = Math.floor(ac.sampleRate * 0.05);
  noise = ac.createBuffer(1, len, ac.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  return noise;
}

function tock(ac: AudioContext, at: number, { pitch = 1, gain = 0.5 }: { pitch?: number; gain?: number } = {}) {
  const out = ac.createGain();
  out.gain.value = gain;
  out.connect(ac.destination);

  // The click of contact.
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac);
  const band = ac.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 2400 * pitch;
  band.Q.value = 1.4;
  const clickGain = ac.createGain();
  clickGain.gain.setValueAtTime(0.9, at);
  clickGain.gain.exponentialRampToValueAtTime(0.001, at + 0.04);
  src.connect(band).connect(clickGain).connect(out);
  src.start(at);
  src.stop(at + 0.05);

  // The body of the board.
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(260 * pitch, at);
  osc.frequency.exponentialRampToValueAtTime(140 * pitch, at + 0.08);
  const bodyGain = ac.createGain();
  bodyGain.gain.setValueAtTime(0.0001, at);
  bodyGain.gain.exponentialRampToValueAtTime(0.8, at + 0.004);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, at + 0.11);
  osc.connect(bodyGain).connect(out);
  osc.start(at);
  osc.stop(at + 0.12);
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

export function play(kind: SoundKind): void {
  try {
    const ac = audio();
    const t = ac.currentTime + 0.005;
    switch (kind) {
      case 'move':
        tock(ac, t);
        break;
      case 'capture':
        tock(ac, t, { pitch: 0.85, gain: 0.75 });
        tock(ac, t + 0.028, { pitch: 1.15, gain: 0.35 });
        break;
      case 'castle':
        tock(ac, t, { gain: 0.5 });
        tock(ac, t + 0.11, { pitch: 1.1, gain: 0.45 });
        break;
      case 'check':
        tock(ac, t, { gain: 0.6 });
        tone(ac, t + 0.02, 988, 0.16, 0.07);
        break;
      case 'end':
        tock(ac, t, { gain: 0.6 });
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
  } catch {
    // Audio is a nicety; ignore failures.
  }
}

export function soundFor(ply: Ply, isLast: boolean, gameOver: boolean): SoundKind {
  if (isLast && gameOver && ply.san.includes('#')) return 'end';
  if (ply.isCheck) return 'check';
  if (ply.isCastle) return 'castle';
  if (ply.isCapture) return 'capture';
  return 'move';
}
