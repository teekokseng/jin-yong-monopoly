// Bundled wuxia audio engine v5: v4 API plus the board playlist.
import { getSharedAudioContext } from "./audioContext.ts";
import { fallbackAudioExt, pickAudioExt } from "./audioFormat.ts";
import { DEFAULT_AUDIO, readAudioSettings, writeAudioSettings } from "../ui/settings.ts";

const BOARD_STEMS = {
  bgmBoardV5: "bgm-board-v5",
  bgmBoardV5Alt: "bgm-board-v5-alt",
};

const FALLBACK_LOOP_SEC = {
  "bgm-board-v5": 42.74,
  "bgm-board-v5-alt": 40.0,
  "bgm-board": 30.0,
  "bgm-title": 20.9,
  "bgm-danger": 6.9,
  "bgm-title-v5": 34.29,
  "bgm-danger-v5": 27.69,
};

// Rendered wuxia loops, the v5 board playlist, and procedural sound effects
export class WuxiaAudioV5 {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.mood = "title";
    this.settings = { ...DEFAULT_AUDIO };
    this.bgmVolume = 0.55;
    this.master = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.bgmSrc = null;
    this.currentMood = null;
    this.wantMood = "title";
    this.buffers = new Map();
    this.loopSec = { ...FALLBACK_LOOP_SEC };
    this.boardPlaylist = ["bgm-board-v5", "bgm-board-v5-alt"];
    this.boardIndex = 0;
    this.boardChain = [];
    this.boardTimer = null;
    this.boardGen = 0;
    this.boardBufs = [];
    this.loading = null;
    this.matchStarted = false;
    this.unlocked = false;
    this.manifestReady = null;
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

  // Resume the one shared AudioContext after the first touch
  unlock() {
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
  setMix(next) {
    this.settings = writeAudioSettings(typeof localStorage === "undefined" ? null : localStorage, { ...this.settings, ...next });
    this.muted = this.settings.muted;
    this.bgmVolume = this.settings.bgm * this.settings.master * 0.9;
    this.applyMix();
    if (this.muted) this.stopBgm();
    else if (this.unlocked) void this.playBgm(this.wantMood);
    return this.settings;
  }

  // Mute or unmute the composed score
  setMuted(flag) {
    this.setMix({ muted: flag });
  }

  // Flip mute and return the new muted state
  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  // Crossfade into title, board, or danger; victory uses the one-shot fanfare
  setMood(mood) {
    this.mood = mood;
    if (mood === "victory") {
      void this.playVictory();
      return;
    }
    const next = mood === "tense" ? "danger" : mood;
    if (next !== "title") this.matchStarted = true;
    void this.playBgm(next);
  }

  // Start the wanted loop after the first gesture
  startBgm(mood = this.mood) {
    this.setMood(mood);
  }

  // Apply master and effect levels
  applyMix() {
    if (!this.master || !this.sfxGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.setValueAtTime(this.muted ? 0 : 1, now);
    this.sfxGain.gain.setValueAtTime(this.settings.sfx * this.settings.master, now);
    if (this.bgmGain) this.bgmGain.gain.setTargetAtTime(this.muted ? 0.0001 : this.bgmVolume, now, 0.05);
  }

  // Read playlist keys and loopSec values from the shipped manifest
  async loadManifest() {
    if (this.manifestReady) return this.manifestReady;
    this.manifestReady = (async () => {
      try {
        const response = await fetch("/assets/manifest.json");
        if (!response.ok) return;
        const manifest = await response.json();
        const audio = manifest.audio || {};
        const playlist = Array.isArray(audio.bgmBoardPlaylist) ? audio.bgmBoardPlaylist : [];
        const stems = playlist.map((key) => BOARD_STEMS[key]).filter(Boolean);
        if (stems.length) this.boardPlaylist = stems;
        for (const key of Object.keys(BOARD_STEMS)) {
          const entry = audio[key];
          if (entry && typeof entry.loopSec === "number") this.loopSec[BOARD_STEMS[key]] = entry.loopSec;
        }
        if (audio.bgmTitleV5 && typeof audio.bgmTitleV5.loopSec === "number") this.loopSec["bgm-title-v5"] = audio.bgmTitleV5.loopSec;
        if (audio.bgmDangerV5 && typeof audio.bgmDangerV5.loopSec === "number") this.loopSec["bgm-danger-v5"] = audio.bgmDangerV5.loopSec;
        const legacy = manifest.audioEngine && manifest.audioEngine.bgm;
        if (legacy) {
          if (legacy.board && typeof legacy.board.loopSec === "number") this.loopSec["bgm-board"] = legacy.board.loopSec;
          if (legacy.title && typeof legacy.title.loopSec === "number") this.loopSec["bgm-title"] = legacy.title.loopSec;
          if (legacy.danger && typeof legacy.danger.loopSec === "number") this.loopSec["bgm-danger"] = legacy.danger.loopSec;
        }
      } catch (_) {
        // Keep the baked loop lengths when the manifest cannot be read
      }
    })();
    return this.manifestReady;
  }

  // Fetch and decode one audio URL, returning null when the file cannot play
  async decodeUrl(url) {
    const ctx = this.unlock();
    if (!ctx) return null;
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      return await ctx.decodeAudioData((await response.arrayBuffer()).slice(0));
    } catch (_) {
      return null;
    }
  }

  // Decode one music file, retrying m4a when ogg fails
  async loadStem(stem) {
    const hit = this.buffers.get(stem);
    if (hit) return hit;
    const preferred = pickAudioExt();
    let buffer = await this.decodeUrl("/assets/audio/" + stem + "." + preferred);
    const fallback = fallbackAudioExt(preferred);
    if (!buffer && fallback) buffer = await this.decodeUrl("/assets/audio/" + stem + "." + fallback);
    if (!buffer) return null;
    this.buffers.set(stem, buffer);
    return buffer;
  }

  // Load title first, then board playlist and danger one file at a time
  async loadQueue(needed) {
    if (this.loading) await this.loading;
    this.loading = (async () => {
      await this.loadManifest();
      if (!(await this.loadStem("bgm-title-v5"))) await this.loadStem("bgm-title");
      if (!this.matchStarted && needed === "title") return;
      for (const stem of this.boardPlaylist) await this.loadStem(stem);
      if (!this.boardPlaylist.some((stem) => this.buffers.get(stem))) await this.loadStem("bgm-board");
      if (!(await this.loadStem("bgm-danger-v5"))) await this.loadStem("bgm-danger");
    })();
    try {
      await this.loading;
    } finally {
      this.loading = null;
    }
  }

  // Segment length: Safari m4a uses manifest loopSec, not the padded buffer
  segmentSec(stem, buffer) {
    const loopSec = this.loopSec[stem];
    if (pickAudioExt() === "m4a" && typeof loopSec === "number" && loopSec > 0) return Math.min(loopSec, buffer.duration);
    if (typeof loopSec === "number" && loopSec > 0) return Math.min(loopSec, buffer.duration);
    return buffer.duration;
  }

  // Crossfade to a decoded loop, or start the alternating board playlist
  async playBgm(mood = "board", fade = 0.8) {
    this.wantMood = mood;
    if (this.muted || !this.unlocked) return;
    if (this.currentMood === mood && this.bgmSrc) return;
    await this.loadQueue(mood);
    if (this.wantMood !== mood || this.muted || !this.ctx || !this.bgmGain) return;
    const t = this.ctx.currentTime;
    this.stopCurrent(fade);
    if (mood === "board") {
      const bufs = this.boardPlaylist.map((stem) => this.buffers.get(stem) || null);
      if (bufs.some(Boolean)) {
        this.startBoardChain(bufs, t, fade);
        return;
      }
    }
    const stem = mood === "board" ? "bgm-board" : this.buffers.get("bgm-" + mood + "-v5") ? "bgm-" + mood + "-v5" : "bgm-" + mood;
    const buf = this.buffers.get(stem);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const loopSec = this.segmentSec(stem, buf);
    if (pickAudioExt() === "m4a" && loopSec < buf.duration) {
      src.loopStart = 0;
      src.loopEnd = loopSec;
    }
    src.connect(this.bgmGain);
    this.bgmGain.gain.setValueAtTime(0.0001, t);
    this.bgmGain.gain.setTargetAtTime(this.bgmVolume, t, fade / 4);
    src.start(t);
    this.bgmSrc = src;
    this.currentMood = mood;
  }

  // Fade out whatever loop is currently audible
  stopCurrent(fade) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.bgmSrc && this.currentMood !== "board") {
      try {
        this.bgmSrc.stop(t + fade);
      } catch (_) {
        // The previous loop may already have stopped
      }
    }
    this.clearBoardChain(fade);
    this.bgmSrc = null;
    this.currentMood = null;
  }

  // Start the gapless board playlist on the shared audio clock
  startBoardChain(bufs, t, fade) {
    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.0001, t);
    master.gain.setTargetAtTime(this.bgmVolume, t, fade / 4);
    master.connect(this.bgmGain);
    this.boardGain = master;
    this.bgmSrc = { stop: () => this.clearBoardChain(0) };
    this.currentMood = "board";
    this.boardBufs = bufs;
    this.boardChain = [];
    const gen = ++this.boardGen;
    const first = this.boardIndex % bufs.length;
    this.scheduleBoardSegment(first, t);
    const seg = this.boardChain[this.boardChain.length - 1];
    if (seg) this.scheduleBoardSegment(this.nextBoardIndex(seg.index), seg.end);
    this.boardTimer = setInterval(() => this.pumpBoardChain(gen), 1000);
  }

  // Queue one playlist track and stop it at loopSec on Safari m4a
  scheduleBoardSegment(index, when) {
    const bufs = this.boardBufs;
    let idx = index % bufs.length;
    for (let k = 0; k < bufs.length && !bufs[idx]; k++) idx = (idx + 1) % bufs.length;
    const buf = bufs[idx];
    if (!buf || !this.ctx) return;
    const stem = this.boardPlaylist[idx] || "bgm-board";
    const dur = this.segmentSec(stem, buf);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.boardGain || this.bgmGain);
    src.start(when);
    src.stop(when + dur);
    this.boardChain.push({ src, start: when, end: when + dur, index: idx });
  }

  // Next playlist slot; board tracks alternate at every loop end
  nextBoardIndex(cur) {
    const n = this.boardBufs.length;
    return (cur + 1) % n;
  }

  // Keep one future segment queued so the hand-off stays gapless
  pumpBoardChain(gen) {
    if (gen !== this.boardGen || !this.ctx || this.currentMood !== "board") return;
    const now = this.ctx.currentTime;
    this.boardChain = this.boardChain.filter((segment) => {
      if (segment.end <= now - 0.1) {
        try {
          segment.src.disconnect();
        } catch (_) {}
        return false;
      }
      return true;
    });
    let guard = 0;
    while (this.boardChain.length && guard++ < 4) {
      const last = this.boardChain[this.boardChain.length - 1];
      if (last.start > now) break;
      const next = this.nextBoardIndex(last.index);
      this.scheduleBoardSegment(next, Math.max(last.end, now));
      this.boardIndex = next;
    }
  }

  // Stop every queued board segment and release the playlist gain
  clearBoardChain(fade = 0.3) {
    this.boardGen++;
    if (this.boardTimer) {
      clearInterval(this.boardTimer);
      this.boardTimer = null;
    }
    const ctx = this.ctx;
    const chain = this.boardChain;
    this.boardChain = [];
    if (!ctx || !chain.length) return;
    const t = ctx.currentTime;
    chain.forEach((segment) => {
      try {
        segment.src.stop(segment.start > t ? t : t + fade + 0.05);
      } catch (_) {}
    });
    if (this.boardGain) {
      const gain = this.boardGain;
      gain.gain.setTargetAtTime(0.0001, t, Math.max(0.01, fade / 4));
      setTimeout(() => {
        try {
          gain.disconnect();
        } catch (_) {}
      }, fade * 1000 + 300);
      this.boardGain = null;
    }
  }

  // Stop the looping score
  stopBgm(fade = 0.4) {
    if (this.currentMood === "board" && this.boardChain.length) this.clearBoardChain(fade);
    else if (this.bgmSrc && this.ctx && this.bgmGain) {
      this.bgmGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, fade / 4);
      try {
        this.bgmSrc.stop(this.ctx.currentTime + fade);
      } catch (_) {}
    }
    this.bgmSrc = null;
    this.currentMood = null;
  }

  // Dip music under dice, buy, and rent so the effect stays clear
  duckBgm(amount = 0.35, ms = 600) {
    const gain = this.boardGain || this.bgmGain;
    if (!gain || !this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    gain.gain.setTargetAtTime(this.bgmVolume * amount, t, 0.03);
    gain.gain.setTargetAtTime(this.bgmVolume, t + ms / 1000, 0.15);
  }

  // Play the victory fanfare once and stop the loop
  async playVictory() {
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
  tone(freq, dur = 0.14, type = "triangle", vol = 0.14, delay = 0, slideTo = null) {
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
  noise(dur = 0.06, vol = 0.08, delay = 0, bandFreq = 1800) {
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
  playTurnBanner() {
    this.tone(523.25, 0.12, "triangle", 0.11, 0);
    this.tone(783.99, 0.18, "triangle", 0.12, 0.09);
  }

  // Dice cup rattle and a bright result ping
  playDiceRoll() {
    this.duckBgm();
    for (let i = 0; i < 6; i++) {
      this.noise(0.035, 0.09, i * 0.06, 1200 + i * 180);
      this.tone(280 + (i % 3) * 90, 0.05, "square", 0.04, i * 0.06);
    }
    this.tone(783.99, 0.16, "triangle", 0.13, 0.38);
  }

  // One footstep pop
  playStep() {
    this.tone(220, 0.055, "sine", 0.11, 0, 340);
    this.noise(0.025, 0.035, 0, 900);
  }

  // Rising chime when a fork choice appears
  playFork() {
    this.tone(659.25, 0.11, "sine", 0.12, 0);
    this.tone(880.0, 0.14, "sine", 0.12, 0.08);
    this.tone(1046.5, 0.18, "triangle", 0.11, 0.16);
  }

  // Woodblock tock and short pluck on the fork tap itself
  playForkPick() {
    this.noise(0.018, 0.10, 0, 2400);
    this.tone(1567.98, 0.045, "square", 0.05, 0, 1100);
    this.tone(783.99, 0.07, "triangle", 0.12, 0.005);
    this.tone(1174.66, 0.12, "triangle", 0.11, 0.055);
  }

  // Coin clink for silver gains
  playCoin() {
    this.tone(1046.5, 0.09, "sine", 0.12, 0);
    this.tone(1318.51, 0.18, "sine", 0.13, 0.07);
  }

  // Short fanfare when a lot is bought
  playBuy() {
    this.duckBgm();
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => this.tone(freq, 0.18, "triangle", 0.13, i * 0.075));
  }

  // Downward sting when rent is paid
  playRent() {
    this.duckBgm();
    this.tone(440, 0.15, "sawtooth", 0.09, 0, 290);
    this.tone(290, 0.22, "sawtooth", 0.09, 0.14, 180);
  }

  // Chest-open sparkle
  playChest() {
    [587.33, 783.99, 987.77, 1174.66].forEach((freq, i) => this.tone(freq, 0.16, "triangle", 0.12, i * 0.065));
  }

  // Happy reaction sting
  playHappy() {
    this.tone(659.25, 0.1, "triangle", 0.12, 0);
    this.tone(880.0, 0.12, "triangle", 0.12, 0.08);
    this.tone(1174.66, 0.22, "triangle", 0.13, 0.16);
  }

  // Shocked reaction sting
  playShocked() {
    this.tone(680, 0.14, "square", 0.08, 0, 240);
    this.noise(0.08, 0.07, 0.02, 1600);
  }

  // Dizzy wobble
  playDizzy() {
    this.tone(520, 0.18, "sine", 0.1, 0, 340);
    this.tone(460, 0.22, "sine", 0.1, 0.16, 260);
  }

  // Dragon skill whoosh
  playDragonVfx() {
    this.noise(0.28, 0.13, 0, 620);
    this.tone(164.81, 0.35, "sawtooth", 0.11, 0, 92.5);
    this.tone(523.25, 0.25, "triangle", 0.12, 0.08, 1046.5);
  }

  // Soft wood click for button presses
  playUi() {
    this.tone(640, 0.04, "square", 0.04, 0);
  }
}

export const wuxiaAudio = new WuxiaAudioV5();
export const WuxiaAudioV4 = WuxiaAudioV5;
export default wuxiaAudio;
