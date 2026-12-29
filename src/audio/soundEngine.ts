import { wuxiaAudio } from "./wuxiaAudioV4.ts";

// 100% Web Audio procedural wuxia-arcade BGM and SFX.

type SfxName =
  | "dice_roll"
  | "step_hop"
  | "buy_land"
  | "upgrade_build"
  | "pay_toll"
  | "collect_gold"
  | "item_cast"
  | "debuff_trigger"
  | "shrine_open"
  | "unlucky_hit"
  | "minigame_win"
  | "minigame_lose"
  | "cheat_unlock";

const PENTA = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private timer: number | null = null;
  private step = 0;
  private nextNote = 0;
  muted = false;

  // Flip the shared mute flag and the composed BGM
  setMuted(flag: boolean): void {
    this.muted = flag;
    wuxiaAudio.setMuted(flag);
    this.applyMute();
  }

  // Apply persisted master, BGM, and SFX levels
  setMix(next: { muted?: boolean; master?: number; bgm?: number; sfx?: number }) {
    const saved = wuxiaAudio.setMix(next);
    this.muted = saved.muted;
    this.applyMute();
    return saved;
  }
  bgmOn = false;
  sfxOn = true;
  mini = false;

  // Create the audio graph after a user gesture
  unlock(): void {
    wuxiaAudio.unlock();
    this.muted = wuxiaAudio.muted;
    if (!wuxiaAudio.muted) wuxiaAudio.startBgm(wuxiaAudio.mood);
    this.bgmOn = false;
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.bgmGain = ctx.createGain();
    this.sfxGain = ctx.createGain();
    this.bgmGain.gain.value = 0.16;
    this.sfxGain.gain.value = 0.28;
    this.bgmGain.connect(this.master);
    this.sfxGain.connect(this.master);
    this.master.connect(ctx.destination);
    this.applyMute();
    this.nextNote = ctx.currentTime + 0.05;
    this.timer = window.setInterval(() => this.pump(), 40);
  }


  // Toggle the looping score
  setBgm(on: boolean): void {
    this.bgmOn = on;
    this.applyMute();
  }

  // Toggle one-shot effects
  setSfx(on: boolean): void {
    this.sfxOn = on;
  }

  // Speed the loop up during mini-games
  setMini(on: boolean): void {
    this.mini = on;
  }

  // Play one named effect through the composed wuxia kit
  play(name: SfxName): void {
    if (this.muted || wuxiaAudio.muted) return;
    if (name === "dice_roll") wuxiaAudio.playDiceRoll();
    else if (name === "step_hop") wuxiaAudio.playStep();
    else if (name === "buy_land" || name === "upgrade_build") wuxiaAudio.playBuy();
    else if (name === "pay_toll") wuxiaAudio.playRent();
    else if (name === "collect_gold") wuxiaAudio.playCoin();
    else if (name === "shrine_open") wuxiaAudio.playChest();
    else if (name === "debuff_trigger" || name === "unlucky_hit") wuxiaAudio.playShocked();
    else if (name === "minigame_win" || name === "cheat_unlock") wuxiaAudio.playHappy();
    else if (name === "minigame_lose") wuxiaAudio.playDizzy();
    else if (name === "item_cast") wuxiaAudio.playDragonVfx();
  }

  // Map engine event types onto effects
  playEvent(type: string): void {
    const map: Record<string, SfxName> = {
      dice_roll: "dice_roll",
      buy_land: "buy_land",
      upgrade_build: "upgrade_build",
      pay_toll: "pay_toll",
      pass_start: "collect_gold",
      collect_gold: "collect_gold",
      item_cast: "item_cast",
      hero_skill: "item_cast",
      debuff_trigger: "debuff_trigger",
      poison_trap: "unlucky_hit",
      villain: "unlucky_hit",
      blackshop: "unlucky_hit",
      shrine_open: "shrine_open",
      chest_open: "shrine_open",
      CHEST_OPEN: "shrine_open",
      chest_good: "collect_gold",
      chest_curse: "unlucky_hit",
      reverse_rent: "collect_gold",
      shop_sell: "collect_gold",
      bank_deposit: "collect_gold",
      bank_withdraw: "collect_gold",
      minigame_win: "minigame_win",
      minigame_lose: "minigame_lose",
      cheat_unlock: "cheat_unlock",
      shop_buy: "buy_land",
    };
    const sfx = map[type];
    if (sfx) this.play(sfx);
  }

  // Apply mute flags to the master bus
  private applyMute(): void {
    if (!this.master || !this.bgmGain) return;
    this.master.gain.value = this.muted ? 0 : 1;
    this.bgmGain.gain.value = this.bgmOn ? 0.16 : 0;
  }

  // Schedule the pentatonic guzheng and woodblock loop
  private pump(): void {
    if (!this.ctx || !this.bgmGain || this.muted || !this.bgmOn) return;
    const bpm = 118 * (this.mini ? 1.12 : 1);
    const stepDur = 60 / bpm / 2;
    while (this.nextNote < this.ctx.currentTime + 0.12) {
      const i = this.step % 16;
      const note = PENTA[[0, 2, 4, 2, 5, 4, 2, 0, 1, 2, 4, 5, 4, 2, 1, 0][i]!]!;
      this.pluck(this.nextNote, note, i % 4 === 0 ? 0.9 : 0.55);
      if (i % 2 === 0) this.wood(this.nextNote, i % 4 === 0);
      this.nextNote += stepDur;
      this.step += 1;
    }
  }

  // Guzheng-like plucked string
  private pluck(time: number, freq: number, vel: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, time);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1800, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.22 * vel, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.42);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.45);
  }

  // Woodblock click
  private wood(time: number, accent: boolean): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(accent ? 880 : 640, time);
    gain.gain.setValueAtTime(accent ? 0.05 : 0.03, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);
    osc.connect(gain);
    gain.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.05);
  }

  // Short pitched blip
  private blip(time: number, freq: number, dur: number, type: OscillatorType, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  // Small chord stab
  private chord(time: number, freqs: number[], dur: number): void {
    for (const f of freqs) this.blip(time, f, dur, "triangle", 0.08);
  }

  // Pitch sweep
  private sweep(time: number, from: number, to: number, dur: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(from, time);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, to), time + dur);
    gain.gain.setValueAtTime(0.08, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  // Filtered noise burst
  private noise(time: number, dur: number, cutoff: number, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const buffer = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    src.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.value = cutoff;
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(time);
    src.stop(time + dur);
  }
}

export const soundEngine = new SoundEngine();
