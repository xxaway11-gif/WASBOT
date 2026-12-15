let audioCtx: AudioContext | null = null;
let muted = false;

export function isSoundMuted(): boolean {
  return muted;
}

export function setSoundMuted(next: boolean): void {
  muted = next;
}

function getCtx(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

export function playTone(freq = 440, durationMs = 70, type: OscillatorType = 'sine', gainVal = 0.06): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(gainVal, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
  } catch {
    // Ignore audio context restrictions
  }
}

export const sfx = {
  move: () => playTone(520, 55, 'triangle', 0.05),
  win: () => {
    playTone(523, 90, 'sine', 0.07);
    setTimeout(() => playTone(659, 90, 'sine', 0.07), 85);
    setTimeout(() => playTone(784, 150, 'sine', 0.08), 170);
  },
  fail: () => {
    playTone(220, 140, 'sawtooth', 0.05);
    setTimeout(() => playTone(165, 180, 'sawtooth', 0.05), 130);
  },
  pad: (idx: number) => {
    const scale = [261.6, 329.6, 392.0, 523.3, 587.3, 659.3, 784.0, 880.0, 987.8];
    playTone(scale[idx % scale.length], 140, 'sine', 0.07);
  },
};
