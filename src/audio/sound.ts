/**
 * Web Audio 合成音效引擎（无任何外部音频资源）。
 * 在 Node 测试 / SSR 环境中自动降级为静默空操作。
 */

export type SoundName =
  | 'click'
  | 'clueFlip'
  | 'bidPulse'
  | 'lock'
  | 'gavel'
  | 'coin'
  | 'win'
  | 'lose'
  | 'pass'
  | 'tick';

let ctx: AudioContext | null = null;
let muted = false;

export function setSoundMuted(value: boolean): void {
  muted = value;
}

export function isSoundMuted(): boolean {
  return muted;
}

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      const w = window as AudioWindow;
      const AC = window.AudioContext ?? w.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    return ctx;
  } catch {
    return null;
  }
}

interface ToneOptions {
  freq: number;
  dur: number;
  type?: OscillatorType;
  vol?: number;
  when?: number;
  slideTo?: number;
}

function tone(o: ToneOptions): void {
  if (!ctx) return;
  const t0 = ctx.currentTime + (o.when ?? 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, t0);
  if (o.slideTo !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.slideTo), t0 + o.dur);
  }
  const vol = o.vol ?? 0.06;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + o.dur + 0.05);
}

interface NoiseOptions {
  dur: number;
  vol?: number;
  when?: number;
  freq?: number;
  q?: number;
}

function noise(o: NoiseOptions): void {
  if (!ctx) return;
  const t0 = ctx.currentTime + (o.when ?? 0);
  const len = Math.max(1, Math.floor(ctx.sampleRate * o.dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = o.freq ?? 1200;
  filter.Q.value = o.q ?? 1;
  const gain = ctx.createGain();
  gain.gain.value = o.vol ?? 0.07;
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(t0);
}

const RECIPES: Record<SoundName, () => void> = {
  click: () => {
    tone({ freq: 640, dur: 0.05, type: 'triangle', vol: 0.045 });
    noise({ dur: 0.02, vol: 0.02, freq: 2400 });
  },
  clueFlip: () => {
    noise({ dur: 0.09, vol: 0.05, freq: 2600, q: 0.7 });
    tone({ freq: 520, dur: 0.09, type: 'triangle', vol: 0.05 });
    tone({ freq: 780, dur: 0.14, type: 'triangle', vol: 0.055, when: 0.07 });
    tone({ freq: 1040, dur: 0.16, type: 'sine', vol: 0.045, when: 0.14 });
  },
  bidPulse: () => {
    tone({ freq: 720, dur: 0.08, type: 'triangle', vol: 0.07 });
    tone({ freq: 1080, dur: 0.12, type: 'triangle', vol: 0.065, when: 0.06 });
    tone({ freq: 180, dur: 0.1, type: 'sine', vol: 0.08 });
  },
  lock: () => {
    noise({ dur: 0.07, vol: 0.13, freq: 1900, q: 2.2 });
    tone({ freq: 110, dur: 0.22, type: 'square', vol: 0.05, slideTo: 70 });
    noise({ dur: 0.06, vol: 0.09, freq: 1300, q: 2, when: 0.13 });
    tone({ freq: 92, dur: 0.2, type: 'triangle', vol: 0.075, when: 0.13 });
    tone({ freq: 392, dur: 0.3, type: 'sine', vol: 0.04, when: 0.2, slideTo: 262 });
  },
  gavel: () => {
    tone({ freq: 120, dur: 0.16, type: 'sine', vol: 0.16 });
    tone({ freq: 70, dur: 0.24, type: 'sine', vol: 0.13, when: 0.012, slideTo: 45 });
    noise({ dur: 0.06, vol: 0.12, freq: 1300 });
    noise({ dur: 0.06, vol: 0.07, freq: 900, when: 0.12 });
    noise({ dur: 0.05, vol: 0.05, freq: 800, when: 0.23 });
  },
  coin: () => {
    tone({ freq: 880, dur: 0.09, type: 'triangle', vol: 0.06 });
    tone({ freq: 1175, dur: 0.1, type: 'triangle', vol: 0.06, when: 0.06 });
    tone({ freq: 1568, dur: 0.2, type: 'sine', vol: 0.055, when: 0.12 });
    noise({ dur: 0.05, vol: 0.03, freq: 3200, when: 0.12 });
  },
  win: () => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      tone({ freq: f, dur: 0.3, type: 'triangle', vol: 0.07, when: i * 0.095 });
      tone({ freq: f / 2, dur: 0.28, type: 'sine', vol: 0.035, when: i * 0.095 });
    });
  },
  lose: () => {
    tone({ freq: 240, dur: 0.3, type: 'sawtooth', vol: 0.035, slideTo: 110 });
    tone({ freq: 180, dur: 0.36, type: 'sine', vol: 0.055, when: 0.13, slideTo: 82 });
  },
  pass: () => {
    tone({ freq: 340, dur: 0.12, type: 'sine', vol: 0.04, slideTo: 220 });
  },
  tick: () => {
    tone({ freq: 900, dur: 0.03, type: 'square', vol: 0.02 });
  },
};

/** 播放一个合成音效（静音或环境不支持时安全忽略） */
export function playSound(name: SoundName): void {
  if (muted) return;
  if (!ensureContext()) return;
  try {
    RECIPES[name]();
  } catch {
    /* 忽略音频异常，音效不得影响游戏流程 */
  }
}

/** 在首次用户手势时预热音频上下文 */
export function unlockAudio(): void {
  ensureContext();
}
