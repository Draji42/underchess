/**
 * Küçük Web Audio ses katmanı. Harici ses dosyası gerektirmez;
 * kısa osilatör ve gürültü patlamaları ile net geri bildirim üretir.
 */

const MUTE_KEY = 'satranc-ruh:muted';

let muted = readMuted();
let context: AudioContext | null = null;

function readMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function getContext(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null;
  try {
    if (!context) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      context = new Ctor();
    }
    if (context.state === 'suspended') {
      void context.resume().catch(() => undefined);
    }
    return context;
  } catch {
    return null;
  }
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(next: boolean): void {
  muted = next;
  try {
    window.localStorage.setItem(MUTE_KEY, next ? '1' : '0');
  } catch {
    // localStorage kapalıysa sessizce devam et.
  }
}

export function toggleMuted(): boolean {
  setMuted(!muted);
  return muted;
}

interface ToneOptions {
  freq: number;
  to?: number;
  start?: number;
  duration?: number;
  type?: OscillatorType;
  volume?: number;
}

function tone(ctx: AudioContext, options: ToneOptions): void {
  const {
    freq,
    to,
    start = 0,
    duration = 0.12,
    type = 'sine',
    volume = 0.05,
  } = options;
  const t0 = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, freq), t0);
  if (to !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + duration);
  }
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.04);
}

interface NoiseOptions {
  start?: number;
  duration?: number;
  volume?: number;
  from?: number;
  to?: number;
}

function noise(ctx: AudioContext, options: NoiseOptions = {}): void {
  const { start = 0, duration = 0.3, volume = 0.12, from = 1400, to = 90 } = options;
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  const t0 = ctx.currentTime + start;
  filter.frequency.setValueAtTime(from, t0);
  filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), t0 + duration);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), t0 + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start(t0);
  source.stop(t0 + duration + 0.03);
}

function play(fn: (ctx: AudioContext) => void): void {
  const ctx = getContext();
  if (!ctx) return;
  try {
    fn(ctx);
  } catch {
    // Ses geri bildirimi oyunu asla kesmemeli.
  }
}

export const sfx = {
  click(): void {
    play((ctx) => {
      tone(ctx, { freq: 620, to: 780, duration: 0.05, type: 'triangle', volume: 0.035 });
    });
  },

  select(): void {
    play((ctx) => {
      tone(ctx, { freq: 420, to: 500, duration: 0.05, type: 'sine', volume: 0.03 });
    });
  },

  deny(): void {
    play((ctx) => {
      tone(ctx, { freq: 170, to: 130, duration: 0.09, type: 'square', volume: 0.03 });
    });
  },

  move(): void {
    play((ctx) => {
      tone(ctx, { freq: 260, to: 390, duration: 0.08, type: 'triangle', volume: 0.05 });
    });
  },

  combatStart(): void {
    play((ctx) => {
      tone(ctx, { freq: 340, to: 240, duration: 0.15, type: 'sawtooth', volume: 0.045 });
      tone(ctx, { freq: 460, to: 300, duration: 0.17, type: 'sawtooth', volume: 0.04, start: 0.12 });
      tone(ctx, { freq: 110, to: 70, duration: 0.24, type: 'sine', volume: 0.09 });
      noise(ctx, { duration: 0.16, volume: 0.04, from: 900, to: 180 });
    });
  },

  hit(): void {
    play((ctx) => {
      tone(ctx, { freq: 190, to: 65, duration: 0.22, type: 'square', volume: 0.075 });
      tone(ctx, { freq: 920, to: 320, duration: 0.07, type: 'triangle', volume: 0.05 });
      noise(ctx, { duration: 0.14, volume: 0.08, from: 1800, to: 220 });
    });
  },

  escaped(): void {
    play((ctx) => {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, index) => {
        tone(ctx, {
          freq,
          duration: 0.2,
          start: index * 0.085,
          type: 'sine',
          volume: 0.05,
        });
      });
      tone(ctx, { freq: 1318.5, duration: 0.32, start: 0.34, type: 'triangle', volume: 0.04 });
    });
  },

  explosion(): void {
    play((ctx) => {
      noise(ctx, { duration: 0.55, volume: 0.2, from: 1500, to: 60 });
      tone(ctx, { freq: 95, to: 32, duration: 0.5, type: 'sine', volume: 0.17 });
      tone(ctx, { freq: 220, to: 45, duration: 0.3, type: 'sawtooth', volume: 0.055 });
    });
  },

  lock(): void {
    play((ctx) => {
      tone(ctx, { freq: 320, to: 280, duration: 0.07, type: 'square', volume: 0.035 });
      tone(ctx, { freq: 250, to: 200, duration: 0.09, type: 'square', volume: 0.035, start: 0.08 });
    });
  },

  promotion(): void {
    play((ctx) => {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
        tone(ctx, {
          freq,
          duration: 0.14,
          start: index * 0.06,
          type: 'triangle',
          volume: 0.045,
        });
      });
    });
  },

  win(): void {
    play((ctx) => {
      [392, 523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, index) => {
        tone(ctx, {
          freq,
          duration: 0.24,
          start: index * 0.1,
          type: 'triangle',
          volume: 0.055,
        });
      });
      tone(ctx, { freq: 261.63, duration: 0.9, start: 0.4, type: 'sine', volume: 0.05 });
    });
  },

  lose(): void {
    play((ctx) => {
      [392, 329.63, 261.63, 196, 146.83].forEach((freq, index) => {
        tone(ctx, {
          freq,
          duration: 0.28,
          start: index * 0.13,
          type: 'sawtooth',
          volume: 0.035,
        });
      });
      tone(ctx, { freq: 80, to: 40, duration: 0.8, start: 0.5, type: 'sine', volume: 0.09 });
    });
  },
};
