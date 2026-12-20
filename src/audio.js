// Procedural Web Audio synthesizer — zero external audio dependencies.
const PENTATONIC = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.master = null;
  }

  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.28;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? 0.28 : 0, this.ctx.currentTime, 0.03);
    }
  }

  _ready() {
    return this.enabled && this.ctx && this.ctx.state === 'running' && this.master;
  }

  _tone(freq, dur, type = 'sine', vol = 0.3, endFreq = null, delay = 0) {
    if (!this._ready()) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playLatch(isBoost = false) {
    this._tone(isBoost ? 340 : 210, 0.09, 'triangle', 0.22, isBoost ? 680 : 320);
  }

  playRelease(perfect, combo = 1) {
    if (perfect) {
      const idx = Math.min(PENTATONIC.length - 1, Math.max(0, combo - 1));
      const base = PENTATONIC[idx];
      this._tone(base, 0.24, 'triangle', 0.32, base * 1.02);
      this._tone(base * 1.5, 0.18, 'sine', 0.16, base * 1.53, 0.03);
    } else {
      this._tone(240, 0.11, 'sine', 0.18, 360);
    }
  }

  playShard(combo = 1) {
    const idx = Math.min(PENTATONIC.length - 1, 3 + (combo % 6));
    const f = PENTATONIC[idx];
    this._tone(f, 0.16, 'sine', 0.24);
    this._tone(f * 2, 0.12, 'triangle', 0.08, null, 0.02);
  }

  playBounce() {
    this._tone(180, 0.1, 'sine', 0.15, 110);
  }

  playShatter() {
    this._tone(220, 0.14, 'sawtooth', 0.14, 90);
    this._tone(140, 0.18, 'triangle', 0.12, 55, 0.03);
  }

  playNewBest() {
    this._tone(523.25, 0.18, 'triangle', 0.24, null, 0);
    this._tone(659.25, 0.2, 'triangle', 0.24, null, 0.07);
    this._tone(783.99, 0.32, 'triangle', 0.26, null, 0.14);
  }

  playSector() {
    this._tone(392.0, 0.28, 'sine', 0.16, null, 0);
    this._tone(587.33, 0.4, 'triangle', 0.18, null, 0.08);
  }

  playDeath() {
    this._tone(240, 0.28, 'sawtooth', 0.18, 82);
    this._tone(160, 0.36, 'triangle', 0.2, 48, 0.05);
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((n, i) => {
      this._tone(n, 0.42, 'triangle', 0.22, null, i * 0.085);
    });
  }

  playStart() {
    this._tone(329.63, 0.14, 'triangle', 0.2);
    this._tone(523.25, 0.24, 'triangle', 0.22, null, 0.06);
  }
}
