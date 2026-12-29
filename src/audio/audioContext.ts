let shared: AudioContext | null = null;

// Create or resume the one AudioContext used by music and sound effects
export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!shared) {
    const AC = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    shared = new AC();
  }
  if (shared.state === "suspended") void shared.resume();
  return shared;
}
