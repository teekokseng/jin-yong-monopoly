// Small machine sounds that follow the volume set in 江湖音律
import { wuxiaAudio } from "../audio/wuxiaAudioV5.ts";

let context = null;

export function wakeSound() {
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume();
  } catch {
    context = null;
  }
}

export function tone(freq, seconds, volume, delay = 0, type = "square") {
  const mix = wuxiaAudio.settings;
  const level = mix.muted ? 0 : volume * mix.master * mix.sfx;
  if (!context || level <= 0) return;
  const osc = context.createOscillator();
  const gain = context.createGain();
  const at = context.currentTime + delay;
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(level, at);
  gain.gain.exponentialRampToValueAtTime(0.0005, at + seconds);
  osc.connect(gain).connect(context.destination);
  osc.start(at);
  osc.stop(at + seconds);
}

export function tune(notes, gap = 0.09, volume = 0.05) {
  notes.forEach((freq, i) => {
    tone(freq, gap * 2.4, volume, i * gap);
    tone(freq * 2, gap * 2, volume * 0.4, i * gap, "triangle");
  });
}
