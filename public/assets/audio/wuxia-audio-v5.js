// 金庸大富翁 — Wuxia Audio Engine v5: v4 API + livelier board playlist (bgm-board-v5 / bgm-board-v5-alt)
// playBgm('board') plays the v5 board tracks and alternates them at each loop end (gapless, scheduled on the audio clock).
// Title / danger play the v5 tracks (bgm-title-v5 / bgm-danger-v5) and fall back to the v4 bgm-title / bgm-danger files.
// SFX behave exactly as in v4. Falls back to the v4 bgm-board loop if the v5 files fail to load.

export class WuxiaAudioV5 {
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
    // v5 board playlist
    this.boardPlaylist = ["bgm-board-v5", "bgm-board-v5-alt"];
    this.boardIndex = 0;
    this.boardChain = [];
    this.boardTimer = null;
    this.boardGen = 0;
    this.boardRotate = "loop";    // "loop": alternate at every loop end; "round": only when nextBoardTrack() is called
    this.boardPendingAdvance = 0;
    this.currentBoardTrack = null;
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

  _ext() {
    try {
      const a = document.createElement("audio");
      return a.canPlayType('audio/ogg; codecs="opus"') ? "ogg" : "m4a"; // iOS Safari -> m4a
    } catch (_) { return "m4a"; }
  }

  // "board" resolves to the v5 playlist track that plays next; title / danger resolve to their v5 file.
  _bgmUrl(mood) {
    const ext = this._ext();
    if (mood === "board") return this.base + "/" + this.boardPlaylist[this.boardIndex % this.boardPlaylist.length] + "." + ext;
    if (mood === "title" || mood === "danger") return this.base + "/bgm-" + mood + "-v5." + ext;
    return this.base + "/bgm-" + mood + "." + ext;
  }

  async _decodeUrl(url) {
    const ctx = this.unlock();
    if (!ctx) return null;
    const res = await fetch(url);
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    return await ctx.decodeAudioData(arr);
  }

  async _loadFile(name) {
    if (this.bgmBuffers[name]) return this.bgmBuffers[name];
    const ext = this._ext();
    let buf = null;
    try { buf = await this._decodeUrl(this.base + "/" + name + "." + ext); } catch (_) {}
    if (!buf && ext === "ogg") { try { buf = await this._decodeUrl(this.base + "/" + name + ".m4a"); } catch (_) {} }
    if (buf) this.bgmBuffers[name] = buf;
    return buf;
  }

  async _loadBgm(mood) {
    if (mood === "board") {
      const bufs = await Promise.all(this.boardPlaylist.map((n) => this._loadFile(n).catch(() => null)));
      if (bufs.some(Boolean)) return bufs;
      const legacy = await this._loadFile("bgm-board").catch(() => null);
      return legacy ? [legacy] : null;
    }
    if (mood === "title" || mood === "danger") {
      const v5 = await this._loadFile("bgm-" + mood + "-v5").catch(() => null);
      if (v5) return v5;
      return await this._loadFile("bgm-" + mood); // v4 fallback
    }
    return await this._loadFile("bgm-" + mood);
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
    this._stopCurrent(fade);
    if (mood === "board" && Array.isArray(buf)) {
      this._startBoardChain(buf, t, fade);
      return;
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

  _stopCurrent(fade) {
    const t = this.ctx.currentTime;
    if (this.bgmSrc && this.currentMood !== "board") {
      const old = this.bgmSrc, oldG = this.bgmGain;
      oldG.gain.setTargetAtTime(0.0001, t, fade / 4);
      setTimeout(() => { try { old.stop(); } catch (_) {} }, fade * 1000 + 200);
    } else if (this.bgmSrc && this.currentMood === "board" && !this.boardChain.length) {
      const old = this.bgmSrc, oldG = this.bgmGain;
      oldG.gain.setTargetAtTime(0.0001, t, fade / 4);
      setTimeout(() => { try { old.stop(); } catch (_) {} }, fade * 1000 + 200);
    }
    this._clearBoardChain(fade);
    this.bgmSrc = null; this.currentMood = null;
  }

  // ---- v5 board playlist ----
  _startBoardChain(bufs, t, fade) {
    const ctx = this.ctx;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, t);
    master.gain.setTargetAtTime(this.bgmVolume, t, fade / 4);
    master.connect(ctx.destination);
    this.bgmGain = master;
    this.bgmSrc = { stop: () => this._clearBoardChain(0) };
    this.currentMood = "board";
    this.boardBufs = bufs;
    this.boardChain = [];
    const gen = ++this.boardGen;
    this._boardGenActive = gen;
    const first = this.boardIndex % bufs.length;
    this._scheduleBoardSegment(first, t);
    // Always keep exactly one segment queued ahead, so the hand-off is gapless even if timers are throttled.
    const seg = this.boardChain[this.boardChain.length - 1];
    this._scheduleBoardSegment(this._nextBoardIndex(seg.index), seg.end);
    this.boardTimer = setInterval(() => this._pumpBoardChain(gen), 1000);
  }

  _scheduleBoardSegment(index, when) {
    const bufs = this.boardBufs;
    let idx = index % bufs.length;
    for (let k = 0; k < bufs.length && !bufs[idx]; k++) idx = (idx + 1) % bufs.length;
    const buf = bufs[idx];
    if (!buf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.bgmGain);
    src.start(when);
    const end = when + buf.duration;
    this.boardChain.push({ src, start: when, end, index: idx });
  }

  _nextBoardIndex(cur) {
    const n = this.boardBufs.length;
    if (this.boardPendingAdvance > 0) {
      this.boardPendingAdvance--;
      return (cur + 1) % n;
    }
    if (this.boardRotate === "loop") return (cur + 1) % n;
    return cur;
  }

  _pumpBoardChain(gen) {
    if (gen !== this.boardGen || !this.ctx || this.currentMood !== "board") return;
    const now = this.ctx.currentTime;
    this.boardChain = this.boardChain.filter((s) => {
      if (s.end <= now - 0.1) { try { s.src.disconnect(); } catch (_) {} return false; }
      return true;
    });
    const playing = this.boardChain.find((s) => s.start <= now && now < s.end);
    if (playing) this.currentBoardTrack = this.boardPlaylist[playing.index] || "bgm-board";
    let guard = 0;
    while (this.boardChain.length && guard++ < 4) {
      const last = this.boardChain[this.boardChain.length - 1];
      if (last.start > now) break;            // a future segment is already queued
      const next = this._nextBoardIndex(last.index);
      this._scheduleBoardSegment(next, Math.max(last.end, now));
      this.boardIndex = next;                 // resume point if board music restarts later
    }
  }

  _clearBoardChain(fade = 0.3) {
    this.boardGen++;
    if (this.boardTimer) { clearInterval(this.boardTimer); this.boardTimer = null; }
    const ctx = this.ctx;
    const chain = this.boardChain;
    this.boardChain = [];
    if (!ctx || !chain.length) return;
    const t = ctx.currentTime;
    chain.forEach((s) => {
      try { s.src.stop(s.start > t ? t : t + fade + 0.05); } catch (_) {}
    });
    if (this.bgmGain) {
      const g = this.bgmGain;
      g.gain.setTargetAtTime(0.0001, t, Math.max(0.01, fade / 4));
      setTimeout(() => { try { g.disconnect(); } catch (_) {} }, fade * 1000 + 300);
    }
  }

  // Queue a switch to the other board track at the next loop boundary (e.g. call once per round).
  nextBoardTrack() {
    this.boardPendingAdvance++;
    // If the upcoming segment is already queued and hasn't started, swap it now so the change lands at the next loop end.
    if (!this.ctx || this.currentMood !== "board" || !this.boardChain.length) return;
    const now = this.ctx.currentTime;
    const last = this.boardChain[this.boardChain.length - 1];
    if (last.start > now + 0.02 && this.boardChain.length >= 2) {
      const prev = this.boardChain[this.boardChain.length - 2];
      const want = this._nextBoardIndex(prev.index);
      if (want !== last.index && this.boardBufs[want]) {
        try { last.src.stop(now); } catch (_) {}
        this.boardChain.pop();
        this._scheduleBoardSegment(want, last.start);
        this.boardIndex = want;
      } else if (want === last.index) {
        this.boardPendingAdvance++; // already the other track; keep the request for the following boundary
      }
    }
  }

  // "loop" = alternate automatically every loop end (default); "round" = alternate only via nextBoardTrack().
  setBoardRotation(mode) { this.boardRotate = mode === "round" ? "round" : "loop"; }

  // Override the playlist (file stems without extension, relative to /assets/audio).
  setBoardPlaylist(list) {
    if (Array.isArray(list) && list.length) { this.boardPlaylist = list.slice(); this.boardIndex = 0; }
  }

  startBgm() { this.bgmPlaying = true; this.playBgm(this.wantMood || "board"); }

  stopBgm(fade = 0.5) {
    this.bgmPlaying = false;
    if (!this.ctx) { this.bgmSrc = null; this.currentMood = null; return; }
    if (this.currentMood === "board" && this.boardChain.length) {
      this._clearBoardChain(fade);
    } else if (this.bgmSrc && this.bgmGain) {
      const s = this.bgmSrc;
      this.bgmGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, fade / 4);
      setTimeout(() => { try { s.stop(); } catch (_) {} }, fade * 1000 + 100);
    }
    this.bgmSrc = null; this.currentMood = null;
  }

  duckBgm(amount = 0.35, ms = 600) {
    if (!this.bgmGain || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.bgmGain.gain.setTargetAtTime(this.bgmVolume * amount, t, 0.03);
    this.bgmGain.gain.setTargetAtTime(this.bgmVolume, t + ms / 1000, 0.15);
  }

  preloadBgm(moods = ["title", "board"]) { moods.forEach((m) => this._loadBgm(m).catch(() => {})); }

  async playVictory() {
    if (this.muted) return;
    const ctx = this.unlock(); if (!ctx) return;
    this.stopBgm(0.3);
    const ext = this._ext();
    try {
      const buf = await this._decodeUrl(this.base + "/sfx-victory." + ext);
      if (!buf) return;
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

  // Fork choice confirm: instant (0 ms latency, synthesized) woodblock tock + bright two-note pluck.
  // Call on the tap itself, before any wind-up, so the tap feels answered within ~10 ms.
  playForkPick() {
    this._noise(0.018, 0.10, 0, 2400);
    this._tone(1567.98, 0.045, "square", 0.05, 0, 1100);
    this._tone(783.99, 0.07, "triangle", 0.12, 0.005);
    this._tone(1174.66, 0.12, "triangle", 0.11, 0.055);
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

export const wuxiaAudio = new WuxiaAudioV5();
export const WuxiaAudioV4 = WuxiaAudioV5;
export default wuxiaAudio;
