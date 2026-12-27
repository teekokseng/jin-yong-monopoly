import type { GameState } from "./types.ts";

// Stable FNV-1a hash of the rules-relevant match state
export function hashState(state: GameState): string {
  const payload = JSON.stringify({
    rngState: state.rngState,
    seq: state.seq,
    mode: state.mode,
    phase: state.phase,
    round: state.round,
    currentPlayer: state.currentPlayer,
    winnerIds: state.winnerIds,
    lastDice: state.lastDice,
    lastSteps: state.lastSteps,
    pending: state.pending,
    players: state.players.map((p) => ({
      heroId: p.heroId,
      cash: p.cash,
      bank: p.bank,
      position: p.position,
      items: p.items,
      alive: p.alive,
      stunned: p.stunned,
      turnsTaken: p.turnsTaken,
      laps: p.laps,
      rentImmuneTurns: p.rentImmuneTurns,
      nextRollForced: p.nextRollForced,
      poisonTurns: p.poisonTurns,
    })),
    tiles: state.tiles.map((t) => ({
      owner: t.owner,
      level: t.level,
      invested: t.invested,
      poisonOwner: t.poisonOwner,
      ironTurns: t.ironTurns,
    })),
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

// True when every numeric field in the state is finite
export function stateIsFinite(state: GameState): boolean {
  const nums = [state.rngState, state.seq, state.round, state.currentPlayer, state.lastSteps];
  for (const p of state.players) nums.push(p.cash, p.bank, p.position, p.stunned, p.turnsTaken, p.laps);
  for (const t of state.tiles) nums.push(t.level, t.invested, t.ironTurns);
  return nums.every((n) => Number.isFinite(n));
}
