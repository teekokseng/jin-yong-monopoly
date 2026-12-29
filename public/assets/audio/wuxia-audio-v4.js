// 金庸大富翁 — Wuxia Audio Engine v4: rendered Chinese-instrument BGM loops (title / board / danger) + procedural SFX
// Inspired by 1998 《哆啦A夢大富翁》 (叮当大富翁) upbeat playful board-game soundscape.

export class WuxiaAudioV4 {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.bgmPlaying = false;
    this.base = "/assets/audio";
    this.bgmBuffers = {};
    this.bgmSrc = null;
    this.bgmGain = null;
    this.bgmVolume = 0.55;
    this.currentMood = null;
    this.wantMood = "title";
    // Mobile: resume on the first touch/click; pause when the tab is hidden
    if (typeof window !== "undefined") {
      const kick = () => { this.unlock(); if (this.bgmPlaying || this.wantMood) this.playBgm(this.wantMood); };
      ["pointerdown", "touchend", "keydown"].forEach((ev) => window.addEventListener(ev, kick, { once: true, passive: true }));
      document.addEventListener("visibilitychange", () => {
        if (!this.ctx) return;
        if (document.hidden) this.ctx.suspend().catch(() => {});
        else if (!this.muted) this.ctx.resume().catch(() => {});
      });
    }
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
    else this.playBgm(this.wantMood || "board");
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

  // ---- BGM v4: real rendered loops (dizi / guzheng / pipa / 堂鼓 / 木鱼 / 锣) ----
  // moods: "title" (侠客行, 92 BPM), "board" (江湖大富翁, 128 BPM), "danger" (危机, 140 BPM)
  _bgmUrl(mood) {
    const a = document.createElement("audio");
    const ext = a.canPlayType('audio/ogg; codecs="opus"') ? "ogg" : "m4a"; // iOS Safari -> m4a
    return `${this.base}/bgm-${mood}.${ext}`;
  }

  async _loadBgm(mood) {
    if (this.bgmBuffers[mood]) return this.bgmBuffers[mood];
    const ctx = this.unlock();
    if (!ctx) return null;
    const res = await fetch(this._bgmUrl(mood));
    const arr = await res.arrayBuffer();
    const buf = await new Promise((ok, bad) => ctx.decodeAudioData(arr, ok, bad));
    this.bgmBuffers[mood] = buf;
    return buf;
  }

  async playBgm(mood = "board", fade = 0.8) {
    this.wantMood = mood;
    if (this.muted) return;
    if (this.currentMood === mood && this.bgmSrc) return;
    let buf;
    try { buf = await this._loadBgm(mood); } catch (e) { return; }
    if (!buf || this.wantMood !== mood || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (this.bgmSrc) {
      const old = this.bgmSrc, oldG = this.bgmGain;
      oldG.gain.setTargetAtTime(0.0001, t, fade / 4);
      setTimeout(() => { try { old.stop(); } catch (_) {} }, fade * 1000 + 200);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.setTargetAtTime(this.bgmVolume, t, fade / 4);
    src.connect(g); g.connect(ctx.destination);
    src.start(t);
    this.bgmSrc = src; this.bgmGain = g; this.currentMood = mood;
  }

  // Back-compat with v3 callers
  startBgm() { this.bgmPlaying = true; this.playBgm(this.wantMood || "board"); }

  stopBgm(fade = 0.5) {
    this.bgmPlaying = false;
    if (this.bgmSrc && this.ctx) {
      const s = this.bgmSrc;
      this.bgmGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, fade / 4);
      setTimeout(() => { try { s.stop(); } catch (_) {} }, fade * 1000 + 100);
    }
    this.bgmSrc = null; this.currentMood = null;
  }

  // Dip music under big moments (dice result, buy, rent) so SFX read clearly
  duckBgm(amount = 0.35, ms = 600) {
    if (!this.bgmGain || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.bgmGain.gain.setTargetAtTime(this.bgmVolume * amount, t, 0.03);
    this.bgmGain.gain.setTargetAtTime(this.bgmVolume, t + ms / 1000, 0.15);
  }

  preloadBgm(moods = ["title", "board"]) { moods.forEach((m) => this._loadBgm(m).catch(() => {})); }

  // One-shot victory fanfare (stops the loop, plays once)
  async playVictory() {
    if (this.muted) return;
    const ctx = this.unlock(); if (!ctx) return;
    this.stopBgm(0.3);
    const ext = this._bgmUrl("board").endsWith(".ogg") ? "ogg" : "m4a";
    try {
      const arr = await (await fetch(`${this.base}/sfx-victory.${ext}`)).arrayBuffer();
      const buf = await new Promise((ok, bad) => ctx.decodeAudioData(arr, ok, bad));
      const src = ctx.createBufferSource(); src.buffer = buf;
      const g = ctx.createGain(); g.gain.value = 0.8;
      src.connect(g); g.connect(ctx.destination); src.start();
    } catch (_) {}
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

export const wuxiaAudio = new WuxiaAudioV4();
export default wuxiaAudio;
