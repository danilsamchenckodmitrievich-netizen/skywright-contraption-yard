// Skywright — Contraption Yard: every sound is synthesized with WebAudio.
// No audio files, no network, nothing to load.
export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { this.ctx = null; }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  toggleMute() { this.muted = !this.muted; return this.muted; }

  tone(freq, dur, type, gain, slideTo) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(gain || 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  noise(dur, gain, lowpass) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpass || 1200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain || 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(t);
  }

  click() { this.tone(660, 0.06, 'square', 0.06); }
  place() { this.tone(220, 0.12, 'triangle', 0.14, 160); }
  // A joint snapping: a short crack. Throttled — a collapsing truss
  // breaks several joints in one step and must sound like one crack.
  breakSound() {
    const now = performance.now();
    if (now - (this._lastBreak || 0) < 70) return;
    this._lastBreak = now;
    this.noise(0.16, 0.28, 800);
    this.tone(170, 0.16, 'sawtooth', 0.1, 60);
  }
  // A hard hit: a thud scaled to the impact speed. Throttled so a
  // resting stack settling does not rattle every frame.
  impactSound(speed) {
    const now = performance.now();
    if (now - (this._lastImpact || 0) < 90) return;
    this._lastImpact = now;
    const g = Math.min(0.25, 0.05 + (speed || 0) / 4000);
    this.noise(0.09, g, 420);
    this.tone(110, 0.09, 'sine', g, 65);
  }
  thud() { this.noise(0.12, 0.22, 300); this.tone(90, 0.14, 'sine', 0.18, 55); }
  snap() { this.tone(880, 0.08, 'square', 0.08, 1320); }
  pop() { this.tone(520, 0.1, 'sine', 0.14, 900); }
  blastSound() { this.noise(0.5, 0.4, 900); this.tone(120, 0.4, 'sawtooth', 0.16, 40); }
  win() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((n, i) => setTimeout(() => this.tone(n, 0.22, 'triangle', 0.14), i * 110));
  }
  score() { this.tone(784, 0.1, 'triangle', 0.12); setTimeout(() => this.tone(988, 0.14, 'triangle', 0.12), 90); }
}
