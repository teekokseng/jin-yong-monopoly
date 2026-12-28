// Procedural 90s wuxia board-game audio, ported from wuxia-audio-v3.js
export class WuxiaAudioV3 {
  ctx: AudioContext | null = null;
  muted = false;
  bgmTimer: number | null = null;
  bgmStep = 0;
  bgmPlaying = false;

  // Create or resume the audio context after a user gesture
  unlock(): AudioContext | null {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  // Mute or unmute, stopping or restarting the town BGM
  setMuted(flag: boolean): void {
    this.muted = flag;
    if (this.muted) this.stopBgm();
    else this.startBgm();
  }

  // Flip mute and return the new muted state
  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  // Short pitched tone with an optional slide
  tone(freq: number, dur = 0.14, type: OscillatorType = "triangle", vol = 0.14, delay = 0, slideTo: number | null = null): void {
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

  // Filtered noise burst for rattles and footsteps
  noise(dur = 0.06, vol = 0.08, delay = 0, bandFreq = 1800): void {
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

  // Upbeat Chinese pentatonic BGM around 116 BPM
  startBgm(): void {
    if (this.muted || this.bgmPlaying) return;
    this.unlock();
    this.bgmPlaying = true;
    const melody = [
      523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 587.33, 523.25, 587.33, 659.25, 783.99, 1046.5, 880.0, 783.99, 0, 880.0, 1046.5, 880.0,
      783.99, 659.25, 783.99, 587.33, 523.25, 587.33, 659.25, 783.99, 659.25, 523.25, 0, 392.0, 0,
    ];
    const bass = [261.63, 0, 196.0, 0, 220.0, 0, 196.0, 0];
    this.bgmTimer = window.setInterval(() => {
      if (this.muted || !this.ctx || this.ctx.state !== "running") return;
      const i = this.bgmStep++;
      const m = melody[i % melody.length]!;
      const b = bass[i % bass.length]!;
      if (m > 0) this.tone(m, 0.22, "triangle", 0.045, 0);
      if (b > 0) this.tone(b, 0.28, "sine", 0.04, 0);
      if (i % 4 === 2) this.noise(0.03, 0.02, 0, 2400);
    }, 258);
  }

  // Stop the looping town melody
  stopBgm(): void {
    this.bgmPlaying = false;
    if (this.bgmTimer) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  // Two-note sting when a turn banner appears
  playTurnBanner(): void {
    this.tone(523.25, 0.12, "triangle", 0.11, 0);
    this.tone(783.99, 0.18, "triangle", 0.12, 0.09);
  }

  // Dice cup rattle and a bright result ping
  playDiceRoll(): void {
    for (let i = 0; i < 6; i++) {
      this.noise(0.035, 0.09, i * 0.06, 1200 + i * 180);
      this.tone(280 + (i % 3) * 90, 0.05, "square", 0.04, i * 0.06);
    }
    this.tone(783.99, 0.16, "triangle", 0.13, 0.38);
  }

  // One footstep pop
  playStep(): void {
    this.tone(220, 0.055, "sine", 0.11, 0, 340);
    this.noise(0.025, 0.035, 0, 900);
  }

  // Rising chime when a fork choice appears
  playFork(): void {
    this.tone(659.25, 0.11, "sine", 0.12, 0);
    this.tone(880.0, 0.14, "sine", 0.12, 0.08);
    this.tone(1046.5, 0.18, "triangle", 0.11, 0.16);
  }

  // Coin clink for silver gains
  playCoin(): void {
    this.tone(1046.5, 0.09, "sine", 0.12, 0);
    this.tone(1318.51, 0.18, "sine", 0.13, 0.07);
  }

  // Short fanfare when a lot is bought
  playBuy(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => this.tone(freq, 0.18, "triangle", 0.13, i * 0.075));
  }

  // Downward sting when rent is paid
  playRent(): void {
    this.tone(440, 0.15, "sawtooth", 0.09, 0, 290);
    this.tone(290, 0.22, "sawtooth", 0.09, 0.14, 180);
  }

  // Chest-open sparkle
  playChest(): void {
    [587.33, 783.99, 987.77, 1174.66].forEach((freq, i) => this.tone(freq, 0.16, "triangle", 0.12, i * 0.065));
  }

  // Happy reaction sting
  playHappy(): void {
    this.tone(659.25, 0.1, "triangle", 0.12, 0);
    this.tone(880.0, 0.12, "triangle", 0.12, 0.08);
    this.tone(1174.66, 0.22, "triangle", 0.13, 0.16);
  }

  // Shocked reaction sting
  playShocked(): void {
    this.tone(680, 0.14, "square", 0.08, 0, 240);
    this.noise(0.08, 0.07, 0.02, 1600);
  }

  // Dizzy wobble
  playDizzy(): void {
    this.tone(520, 0.18, "sine", 0.1, 0, 340);
    this.tone(460, 0.22, "sine", 0.1, 0.16, 260);
  }

  // Dragon skill whoosh
  playDragonVfx(): void {
    this.noise(0.28, 0.13, 0, 620);
    this.tone(164.81, 0.35, "sawtooth", 0.11, 0, 92.5);
    this.tone(523.25, 0.25, "triangle", 0.12, 0.08, 1046.5);
  }
}

export const wuxiaAudio = new WuxiaAudioV3();
