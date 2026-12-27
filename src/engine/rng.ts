// Deterministic mulberry32 PRNG stored on state.rngState.

// Advance mulberry32 and return a float in [0, 1)
export function nextFloat(state: { rngState: number }): number {
  let t = (state.rngState + 0x6d2b79f5) >>> 0;
  state.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Inclusive integer roll from min to max
export function nextInt(state: { rngState: number }, min: number, max: number): number {
  const span = max - min + 1;
  return min + Math.floor(nextFloat(state) * span);
}

// Pick one element from a non-empty list
export function pickOne<T>(state: { rngState: number }, list: readonly T[]): T {
  return list[nextInt(state, 0, list.length - 1)]!;
}

// Fisher-Yates shuffle copy
export function shuffle<T>(state: { rngState: number }, list: readonly T[]): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = nextInt(state, 0, i);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

// Seed the PRNG from a match seed
export function seedRng(seed: number): number {
  return (seed >>> 0) || 1;
}
