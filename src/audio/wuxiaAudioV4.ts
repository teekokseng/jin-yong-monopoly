import { DEFAULT_AUDIO, readAudioSettings, writeAudioSettings, type AudioSettings } from "../ui/settings.ts";
import { getSharedAudioContext } from "./audioContext.ts";
import { fallbackAudioExt, pickAudioExt } from "./audioFormat.ts";

export type BgmMood = "title" | "board" | "danger" | "victory" | "tense";

type PlayMood = "title" | "board" | "danger";

// Rendered wuxia loops plus the existing procedural sound effects
export class WuxiaAudioV4 {
  ctx: AudioContext | null = null;
  muted = false;
  mood: BgmMood = "title";
  settings: AudioSettings = { ...DEFAULT_AUDIO };
  bgmVolume = 0.55;
  private master: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private bgmSrc: AudioBufferSourceNode | null = null;
  private currentMood: PlayMood | null = null;
  private wantMood: PlayMood = "title";
  private buffers = new Map<string, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private matchStarted = false;
  private unlocked = false;

  constructor() {
    if (typeof localStorage !== "undefined") this.settings = readAudioSettings(localStorage);
    this.muted = this.settings.muted;
    this.bgmVolume = this.settings.bgm * this.settings.master;
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (!this.ctx) return;
        if (document.hidden) void this.ctx.suspend();
        else if (!this.muted) void this.ctx.resume();
      });
    }
  }

  // Create or resume the audio context after a user gesture
  unlock(): AudioContext | null {
    if (!this.ctx) {
      const ctx = getSharedAudioContext();
      if (!ctx) return null;
      this.ctx = ctx;
      this.master = this.ctx.createGain();
      this.bgmGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.bgmGain.connect(this.master);
      this.sfxGain.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.applyMix();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    this.unlocked = true;
    return this.ctx;
  }

  // Persist slider levels and push BGM volume into the playing loop
  setMix(next: Partial<AudioSettings>): AudioSettings {
    this.settings = writeAudioSettings(typeof localStorage === "undefined" ? null : localStorage, { ...this.settings, ...next });
    this.muted = this.settings.muted;
    this.bgmVolume = this.settings.bgm * this.settings.master * 0.9;
    this.applyMix();
    if (this.muted) this.stopBgm();
    else if (this.unlocked) void this.playBgm(this.wantMood);
    return this.settings;
  }

  // Mute or unmute the composed score
  setMuted(flag: boolean): void {
    this.setMix({ muted: flag });
  }

  // Flip mute and return the new muted state
  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  // Crossfade into title, board, or danger; victory uses the one-shot fanfare
  setMood(mood: BgmMood): void {
    this.mood = mood;
    if (mood === "victory") {
      void this.playVictory();
      return;
    }
    const next: PlayMood = mood === "tense" ? "danger" : mood;
    if (next !== "title") this.matchStarted = true;
    void this.playBgm(next);
  }

  // Start the wanted loop after the first gesture
  startBgm(mood: BgmMood = this.mood): void {
    this.setMood(mood);
  }

  // Apply master and effect levels
  private applyMix(): void {
    if (!this.master || !this.sfxGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.setValueAtTime(this.muted ? 0 : 1, now);
    this.sfxGain.gain.setValueAtTime(this.settings.sfx * this.settings.master, now);
    if (this.bgmGain) this.bgmGain.gain.setTargetAtTime(this.muted ? 0.0001 : this.bgmVolume, now, 0.05);
  }

  // Public URL for one composed file in the browser's playable format
  private fileUrl(stem: string): string {
    return "/assets/audio/" + stem + "." + pickAudioExt();
  }

  // Fetch and decode one audio URL, returning null when the file cannot play
  private async decodeUrl(url: string): Promise<AudioBuffer | null> {
    const ctx = this.unlock();
    if (!ctx) return null;
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      return await ctx.decodeAudioData((await response.arrayBuffer()).slice(0));
    } catch {
      return null;
    }
  }

  // Decode one music file, retrying m4a when ogg fails, then giving up quietly
  private async loadStem(stem: string): Promise<AudioBuffer | null> {
    const hit = this.buffers.get(stem);
    if (hit) return hit;
    const preferred = pickAudioExt();
    let buffer = await this.decodeUrl("/assets/audio/" + stem + "." + preferred);
    const fallback = fallbackAudioExt(preferred);
    if (!buffer && fallback) buffer = await this.decodeUrl("/assets/audio/" + stem + "." + fallback);
    if (!buffer) {
      console.warn("无法解码音轨 " + stem);
      return null;
    }
    this.buffers.set(stem, buffer);
    return buffer;
  }

  // Load title first, then board and danger one at a time after the match starts
  private async loadQueue(needed: PlayMood): Promise<void> {
    if (this.loading) await this.loading;
    this.loading = (async () => {
      await this.loadStem("bgm-title");
      if (!this.matchStarted && needed === "title") return;
      await this.loadStem("bgm-board");
      await this.loadStem("bgm-danger");
    })();
    try {
      await this.loading;
    } finally {
      this.loading = null;
    }
  }

  // Crossfade to a decoded loop
  async playBgm(mood: PlayMood = "board", fade = 0.8): Promise<void> {
    this.wantMood = mood;
    if (this.muted || !this.unlocked) return;
    if (this.currentMood === mood && this.bgmSrc) return;
    await this.loadQueue(mood);
    const buf = this.buffers.get("bgm-" + mood);
    if (!buf || this.wantMood !== mood || this.muted || !this.ctx || !this.bgmGain) return;
    const t = this.ctx.currentTime;
    if (this.bgmSrc) {
      const old = this.bgmSrc;
      try {
        old.stop(t + fade);
      } catch {
        // The previous loop may already have stopped
      }
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.bgmGain);
    this.bgmGain.gain.setValueAtTime(0.0001, t);
    this.bgmGain.gain.setTargetAtTime(this.bgmVolume, t, fade / 4);
    src.start(t);
    this.bgmSrc = src;
    this.currentMood = mood;
  }

  // Stop the looping score
  stopBgm(fade = 0.4): void {
    if (this.bgmSrc && this.ctx && this.bgmGain) {
      this.bgmGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, fade / 4);
      try {
        this.bgmSrc.stop(this.ctx.currentTime + fade);
      } catch {
        // Ignore a loop that already ended
      }
    }
    this.bgmSrc = null;
    this.currentMood = null;
  }

  // Dip music under dice, buy, and rent so the effect stays clear
  duckBgm(amount = 0.35, ms = 600): void {
    if (!this.bgmGain || !this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    this.bgmGain.gain.setTargetAtTime(this.bgmVolume * amount, t, 0.03);
    this.bgmGain.gain.setTargetAtTime(this.bgmVolume, t + ms / 1000, 0.15);
  }

  // Play the victory fanfare once and stop the loop
  async playVictory(): Promise<void> {
    if (this.muted) return;
    const ctx = this.unlock();
    if (!ctx || !this.sfxGain) return;
    this.stopBgm(0.3);
    const buffer = await this.loadStem("sfx-victory");
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.sfxGain);
    src.start();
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

  // Two-note sting when a turn banner appears
  playTurnBanner(): void {
    this.tone(523.25, 0.12, "triangle", 0.11, 0);
    this.tone(783.99, 0.18, "triangle", 0.12, 0.09);
  }

  // Dice cup rattle and a bright result ping
  playDiceRoll(): void {
    this.duckBgm();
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
    this.duckBgm();
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => this.tone(freq, 0.18, "triangle", 0.13, i * 0.075));
  }

  // Downward sting when rent is paid
  playRent(): void {
    this.duckBgm();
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

export const wuxiaAudio = new WuxiaAudioV4();
