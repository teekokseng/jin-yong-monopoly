import { DEFAULT_AUDIO, readAudioSettings, writeAudioSettings, type AudioSettings } from "../ui/settings.ts";

export type BgmMood = "title" | "board" | "tense" | "victory";

const PENTA = [293.66, 329.63, 392.0, 440.0, 493.88, 587.33, 659.25, 783.99, 880.0];

// Procedural 90s wuxia board-game audio, ported from wuxia-audio-v3.js
export class WuxiaAudioV3 {
  ctx: AudioContext | null = null;
  muted = false;
  bgmTimer: number | null = null;
  bgmStep = 0;
  bgmPlaying = false;
  mood: BgmMood = "title";
  settings: AudioSettings = { ...DEFAULT_AUDIO };
  private master: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private nextNote = 0;
  private fadeUntil = 0;

  constructor() {
    if (typeof localStorage !== "undefined") this.settings = readAudioSettings(localStorage);
    this.muted = this.settings.muted;
  }

  // Create or resume the audio context after a user gesture
  unlock(): AudioContext | null {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.bgmGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.bgmGain.connect(this.master);
      this.sfxGain.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.applyMix();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  // Persist and apply master, BGM, and SFX levels
  setMix(next: Partial<AudioSettings>): AudioSettings {
    this.settings = writeAudioSettings(typeof localStorage === "undefined" ? null : localStorage, { ...this.settings, ...next });
    this.muted = this.settings.muted;
    this.applyMix();
    if (this.muted) this.stopBgm();
    else if (this.ctx) this.startBgm(this.mood);
    return this.settings;
  }

  // Mute or unmute, stopping or restarting the town BGM
  setMuted(flag: boolean): void {
    this.setMix({ muted: flag });
  }

  // Flip mute and return the new muted state
  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  // Crossfade into a title, board, tense, or victory cue
  setMood(mood: BgmMood): void {
    if (this.mood === mood && this.bgmPlaying) return;
    this.mood = mood;
    this.bgmStep = 0;
    if (!this.ctx || !this.bgmGain) return;
    const now = this.ctx.currentTime;
    this.bgmGain.gain.cancelScheduledValues(now);
    this.bgmGain.gain.setValueAtTime(this.bgmGain.gain.value, now);
    this.bgmGain.gain.linearRampToValueAtTime(0.0001, now + 0.28);
    this.fadeUntil = now + 0.32;
    window.setTimeout(() => {
      if (!this.bgmGain || !this.ctx) return;
      this.applyMix(0.45);
    }, 320);
    if (!this.muted) this.startBgm(mood);
  }

  // Apply the saved mix onto the Web Audio buses
  private applyMix(fadeSec = 0): void {
    if (!this.master || !this.bgmGain || !this.sfxGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    const master = this.muted ? 0 : this.settings.master;
    const bgm = this.settings.bgm * 0.34;
    const sfx = this.settings.sfx * 0.9;
    if (fadeSec > 0) {
      this.master.gain.linearRampToValueAtTime(master, now + fadeSec);
      this.bgmGain.gain.linearRampToValueAtTime(bgm, now + fadeSec);
      this.sfxGain.gain.linearRampToValueAtTime(sfx, now + fadeSec);
    } else {
      this.master.gain.setValueAtTime(master, now);
      this.bgmGain.gain.setValueAtTime(bgm, now);
      this.sfxGain.gain.setValueAtTime(sfx, now);
    }
  }

  // Short pitched tone with an optional slide
  tone(freq: number, dur = 0.14, type: OscillatorType = "triangle", vol = 0.14, delay = 0, slideTo: number | null = null): void {
    if (this.muted) return;
    const ctx = this.unlock();
    if (!ctx || !this.sfxGain) return;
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
    gain.connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  // Filtered noise burst for rattles and footsteps
  noise(dur = 0.06, vol = 0.08, delay = 0, bandFreq = 1800): void {
    if (this.muted) return;
    const ctx = this.unlock();
    if (!ctx || !this.sfxGain) return;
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
    gain.connect(this.sfxGain);
    src.start(ctx.currentTime + delay);
  }

  // Start the looping wuxia score for the current mood
  startBgm(mood: BgmMood = this.mood): void {
    this.mood = mood;
    if (this.muted) return;
    const ctx = this.unlock();
    if (!ctx) return;
    if (this.bgmPlaying) return;
    this.bgmPlaying = true;
    this.nextNote = ctx.currentTime + 0.05;
    this.bgmTimer = window.setInterval(() => this.pump(), 30);
  }

  // Stop the looping town melody
  stopBgm(): void {
    this.bgmPlaying = false;
    if (this.bgmTimer) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  // Schedule the next bars of dizi, plucked strings, bass, and drums
  private pump(): void {
    if (!this.ctx || this.muted || !this.bgmPlaying) return;
    if (this.ctx.currentTime < this.fadeUntil) return;
    const bpm = this.mood === "title" ? 112 : this.mood === "tense" ? 108 : this.mood === "victory" ? 124 : 120;
    const stepDur = 60 / bpm / 2;
    while (this.nextNote < this.ctx.currentTime + 0.16) {
      this.playBar(this.nextNote, this.bgmStep, stepDur);
      this.nextNote += stepDur;
      this.bgmStep += 1;
    }
  }

  // One eighth-note of the current A/B/bridge arrangement
  private playBar(time: number, step: number, stepDur: number): void {
    const bar = Math.floor(step / 8) % 16;
    const section = bar < 8 ? "A" : bar < 12 ? "B" : "bridge";
    const i = step % 8;
    const melody = this.melodyFor(section);
    const note = melody[step % melody.length] ?? 0;
    if (note > 0) this.dizi(time, note, stepDur * 1.6, this.mood === "tense" ? 0.07 : 0.09);
    if (i % 2 === 0) this.pluck(time, PENTA[(step + (section === "B" ? 2 : 0)) % 5]! / 2, 0.07);
    if (i === 0 || i === 4) this.bass(time, this.mood === "tense" ? 110 : 146.83);
    if (i % 2 === 0) this.wood(time, i === 0);
    if (i === 0 || (section !== "A" && i === 4)) this.drum(time, i === 0);
    if (section === "bridge" && i === 7) this.cymbal(time);
    if (this.mood === "tense" && i === 6) this.erhu(time, 220, 196);
    if (this.mood === "victory" && step > 24) this.stopBgm();
  }

  // Memorable lead line for each form section
  private melodyFor(section: "A" | "B" | "bridge"): number[] {
    if (this.mood === "title") {
      if (section === "B") return [392, 440, 493.88, 587.33, 493.88, 440, 392, 329.63];
      if (section === "bridge") return [329.63, 392, 440, 392, 293.66, 329.63, 392, 0];
      return [293.66, 329.63, 392, 440, 392, 329.63, 293.66, 0, 329.63, 392, 440, 493.88, 440, 392, 329.63, 293.66];
    }
    if (this.mood === "tense") {
      if (section === "B") return [220, 246.94, 261.63, 246.94, 220, 196, 220, 0];
      return [196, 220, 246.94, 220, 196, 174.61, 196, 0];
    }
    if (this.mood === "victory") return [392, 493.88, 587.33, 783.99, 659.25, 587.33, 783.99, 880];
    if (section === "B") return [440, 493.88, 587.33, 659.25, 587.33, 493.88, 440, 392, 440, 587.33, 659.25, 783.99, 659.25, 587.33, 493.88, 440];
    if (section === "bridge") return [392, 440, 392, 329.63, 293.66, 329.63, 392, 440];
    return [392, 440, 493.88, 587.33, 493.88, 440, 392, 329.63, 392, 493.88, 587.33, 659.25, 587.33, 493.88, 440, 392];
  }

  // Flute-like lead with a light vibrato
  private dizi(time: number, freq: number, dur: number, vol: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const vib = this.ctx.createOscillator();
    const vibGain = this.ctx.createGain();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, time);
    vib.frequency.setValueAtTime(5.2, time);
    vibGain.gain.setValueAtTime(freq * 0.012, time);
    vib.connect(vibGain);
    vibGain.connect(osc.frequency);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(vol, time + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    vib.start(time);
    osc.stop(time + dur + 0.02);
    vib.stop(time + dur + 0.02);
  }

  // Guzheng or pipa plucked arpeggio tone
  private pluck(time: number, freq: number, vol: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, time);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(2100, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(vol, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.28);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.3);
  }

  // Soft bass under the downbeats
  private bass(time: number, freq: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.08, time + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.32);
    osc.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.34);
  }

  // Erhu-like slide for tense phrases
  private erhu(time: number, from: number, to: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(from, time);
    osc.frequency.exponentialRampToValueAtTime(to, time + 0.28);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.035, time + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.3);
    osc.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.32);
  }

  // Woodblock click
  private wood(time: number, accent: boolean): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(accent ? 920 : 680, time);
    gain.gain.setValueAtTime(accent ? 0.035 : 0.02, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.035);
    osc.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.04);
  }

  // Small drum thump
  private drum(time: number, accent: boolean): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(accent ? 140 : 110, time);
    osc.frequency.exponentialRampToValueAtTime(60, time + 0.12);
    gain.gain.setValueAtTime(accent ? 0.09 : 0.05, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
    osc.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.15);
  }

  // Short cymbal accent at the end of a bridge
  private cymbal(time: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const len = Math.floor(this.ctx.sampleRate * 0.18);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    src.buffer = buf;
    filter.type = "highpass";
    filter.frequency.value = 4200;
    gain.gain.setValueAtTime(0.04, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);
    src.start(time);
    src.stop(time + 0.2);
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

  // Soft wood click for button presses
  playUi(): void {
    this.tone(640, 0.04, "square", 0.04, 0);
  }
}

export const wuxiaAudio = new WuxiaAudioV3();
