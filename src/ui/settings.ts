export interface AudioSettings {
  muted: boolean;
  master: number;
  bgm: number;
  sfx: number;
}

export const SETTINGS_KEY = "jy_audio_settings";

export const DEFAULT_AUDIO: AudioSettings = {
  muted: false,
  master: 0.86,
  bgm: 0.72,
  sfx: 0.84,
};

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

// Clamp a saved volume into the 0..1 range
function clampVolume(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

// Read persisted BGM and SFX levels, falling back to the defaults
export function readAudioSettings(storage: StorageLike | null): AudioSettings {
  if (!storage) return { ...DEFAULT_AUDIO };
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_AUDIO };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      muted: parsed.muted === true,
      master: clampVolume(Number(parsed.master), DEFAULT_AUDIO.master),
      bgm: clampVolume(Number(parsed.bgm), DEFAULT_AUDIO.bgm),
      sfx: clampVolume(Number(parsed.sfx), DEFAULT_AUDIO.sfx),
    };
  } catch {
    return { ...DEFAULT_AUDIO };
  }
}

// Write the current audio mix so the next visit keeps the same levels
export function writeAudioSettings(storage: StorageLike | null, settings: AudioSettings): AudioSettings {
  const next: AudioSettings = {
    muted: settings.muted === true,
    master: clampVolume(settings.master, DEFAULT_AUDIO.master),
    bgm: clampVolume(settings.bgm, DEFAULT_AUDIO.bgm),
    sfx: clampVolume(settings.sfx, DEFAULT_AUDIO.sfx),
  };
  if (storage) storage.setItem(SETTINGS_KEY, JSON.stringify(next));
  return next;
}
