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
    remainingSteps: state.remainingSteps,
    pending: state.pending,
    saodisengNode: state.saodisengNode,
    roadblockNode: state.roadblockNode,
    players: state.players.map((player) => ({
      heroId: player.heroId,
      cash: player.cash,
      bank: player.bank,
      nodeId: player.nodeId,
      zone: player.zone,
      lastNodeId: player.lastNodeId,
      items: player.items,
      coins: player.coins,
      alive: player.alive,
      sleepTurns: player.sleepTurns,
      jailTurns: player.jailTurns,
      flyTurns: player.flyTurns,
      cloneTurns: player.cloneTurns,
      reverseTurns: player.reverseTurns,
      bombTurns: player.bombTurns,
      charge: player.charge,
    })),
    properties: state.properties.map((prop) => ({
      nodeId: prop.nodeId,
      owner: prop.owner,
      level: prop.level,
      invested: prop.invested,
    })),
    roadItems: state.roadItems,
    pouches: state.pouches,
    coins: state.coins,
    dayEvent: state.dayEvent,
    jackpot: state.jackpot,
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

// True when every numeric field in the state is finite and purses stay non-negative
export function stateIsFinite(state: GameState): boolean {
  const nums = [state.rngState, state.seq, state.round, state.currentPlayer, state.lastSteps, state.remainingSteps, state.jackpot ?? 0];
  for (const player of state.players) nums.push(player.cash, player.bank, player.coins ?? 0, player.turnsTaken, player.sleepTurns, player.bombTurns);
  for (const prop of state.properties) nums.push(prop.level, prop.invested);
  if (!nums.every((n) => Number.isFinite(n))) return false;
  return state.players.every((player) => player.cash >= 0 && player.bank >= 0);
}
