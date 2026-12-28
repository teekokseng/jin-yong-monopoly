// 金庸大富翁 — Procedural 90s Wuxia-Arcade Web Audio Engine (0 KB external audio bloat)
// Inspired by 1998 《哆啦A夢大富翁》 (叮当大富翁) upbeat playful board-game soundscape.

export class WuxiaAudioV3 {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.bgmPlaying = false;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(flag) {
    this.muted = !!flag;
    if (this.muted) this.stopBgm();
    else this.startBgm();
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _tone(freq, dur = 0.14, type = "triangle", vol = 0.14, delay = 0, slideTo = null) {
    if (this.muted) return;
    const ctx = this.unlock();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  _noise(dur = 0.06, vol = 0.08, delay = 0, bandFreq = 1800) {
    if (this.muted) return;
    const ctx = this.unlock();
    if (!ctx) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.45));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = bandFreq;
    const gain = ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime + delay);
  }

  // Upbeat Chinese pentatonic BGM (C5 D5 E5 G5 A5 C6) ~116 BPM
  startBgm() {
    if (this.muted || this.bgmPlaying) return;
    this.unlock();
    this.bgmPlaying = true;
    const melody = [
      523.25, 659.25, 783.99, 659.25, 880.00, 783.99, 659.25, 587.33,
      523.25, 587.33, 659.25, 783.99, 1046.50, 880.00, 783.99, 0,
      880.00, 1046.50, 880.00, 783.99, 659.25, 783.99, 587.33, 523.25,
      587.33, 659.25, 783.99, 659.25, 523.25, 0, 392.00, 0
    ];
    const bass = [261.63, 0, 196.00, 0, 220.00, 0, 196.00, 0];
    this.bgmTimer = setInterval(() => {
      if (this.muted || !this.ctx || this.ctx.state !== "running") return;
      const i = this.bgmStep++;
      const m = melody[i % melody.length];
      const b = bass[i % bass.length];
      if (m > 0) this._tone(m, 0.22, "triangle", 0.045, 0);
      if (b > 0) this._tone(b, 0.28, "sine", 0.04, 0);
      if (i % 4 === 2) this._noise(0.03, 0.02, 0, 2400); // crisp wooden clapper
    }, 258);
  }

  stopBgm() {
    this.bgmPlaying = false;
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  playTurnBanner() {
    this._tone(523.25, 0.12, "triangle", 0.11, 0);
    this._tone(783.99, 0.18, "triangle", 0.12, 0.09);
  }

  playDiceRoll() {
    for (let i = 0; i < 6; i++) {
      this._noise(0.035, 0.09, i * 0.06, 1200 + i * 180);
      this._tone(280 + (i % 3) * 90, 0.05, "square", 0.04, i * 0.06);
    }
    this._tone(783.99, 0.16, "triangle", 0.13, 0.38);
  }

  playStep() {
    this._tone(220, 0.055, "sine", 0.11, 0, 340);
    this._noise(0.025, 0.035, 0, 900);
  }

  playFork() {
    this._tone(659.25, 0.11, "sine", 0.12, 0);
    this._tone(880.00, 0.14, "sine", 0.12, 0.08);
    this._tone(1046.50, 0.18, "triangle", 0.11, 0.16);
  }

  playCoin() {
    this._tone(1046.50, 0.09, "sine", 0.12, 0);
    this._tone(1318.51, 0.18, "sine", 0.13, 0.07);
  }

  playBuy() {
    [523.25, 659.25, 783.99, 1046.50].forEach((f, i) =>
      this._tone(f, 0.18, "triangle", 0.13, i * 0.075)
    );
  }

  playRent() {
    this._tone(440, 0.15, "sawtooth", 0.09, 0, 290);
    this._tone(290, 0.22, "sawtooth", 0.09, 0.14, 180);
  }

  playChest() {
    [587.33, 783.99, 987.77, 1174.66].forEach((f, i) =>
      this._tone(f, 0.16, "triangle", 0.12, i * 0.065)
    );
  }

  playHappy() {
    this._tone(659.25, 0.1, "triangle", 0.12, 0);
    this._tone(880.00, 0.12, "triangle", 0.12, 0.08);
    this._tone(1174.66, 0.22, "triangle", 0.13, 0.16);
  }

  playShocked() {
    this._tone(680, 0.14, "square", 0.08, 0, 240);
    this._noise(0.08, 0.07, 0.02, 1600);
  }

  playDizzy() {
    this._tone(520, 0.18, "sine", 0.1, 0, 340);
    this._tone(460, 0.22, "sine", 0.1, 0.16, 260);
  }

  playDragonVfx() {
    this._noise(0.28, 0.13, 0, 620);
    this._tone(164.81, 0.35, "sawtooth", 0.11, 0, 92.5);
    this._tone(523.25, 0.25, "triangle", 0.12, 0.08, 1046.5);
  }
}

export const wuxiaAudio = new WuxiaAudioV3();
export default wuxiaAudio;
