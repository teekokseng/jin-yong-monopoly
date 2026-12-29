import { wuxiaAudio as bundledAudio, WuxiaAudioV5 } from "./wuxia-audio-v5.js";
import type { AudioSettings } from "../ui/settings.ts";

export type BgmMood = "title" | "board" | "danger" | "victory" | "tense";

export interface WuxiaAudioApi {
  ctx: AudioContext | null;
  muted: boolean;
  mood: BgmMood;
  settings: AudioSettings;
  unlock(): AudioContext | null;
  setMix(next: Partial<AudioSettings>): AudioSettings;
  setMuted(flag: boolean): void;
  toggleMute(): boolean;
  setMood(mood: BgmMood): void;
  startBgm(mood?: BgmMood): void;
  playBgm(mood?: "title" | "board" | "danger", fade?: number): Promise<void>;
  stopBgm(fade?: number): void;
  duckBgm(amount?: number, ms?: number): void;
  playVictory(): Promise<void>;
  playTurnBanner(): void;
  playDiceRoll(): void;
  playStep(): void;
  playFork(): void;
  playForkPick(): void;
  playCoin(): void;
  playBuy(): void;
  playRent(): void;
  playChest(): void;
  playHappy(): void;
  playShocked(): void;
  playDizzy(): void;
  playDragonVfx(): void;
  playUi(): void;
}

// Shared bundled engine used by the match, title, and audio menu
export const wuxiaAudio = bundledAudio as unknown as WuxiaAudioApi;
export { WuxiaAudioV5 };
