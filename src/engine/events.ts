import type { GameEvent, GameState, PendingChoice, PlayerState, PropertyState } from "./types.ts";

// Append a monotonic event and a short log line
export function emit(
  state: GameState,
  events: GameEvent[],
  type: string,
  message: string,
  extra: Partial<GameEvent> = {},
): void {
  state.seq += 1;
  const event: GameEvent = { seq: state.seq, type, message, ...extra };
  events.push(event);
  state.log.push(message);
  if (state.log.length > 80) state.log.shift();
}

// Copy one player without sharing the item bag
function clonePlayer(player: PlayerState): PlayerState {
  return { ...player, items: player.items.slice(), coins: player.coins ?? 0 };
}

// Copy a pending choice without sharing arrays
function clonePending(pending: PendingChoice | null): PendingChoice | null {
  if (!pending) return null;
  if (pending.kind === "direction") return { kind: "direction", choices: pending.choices.slice() };
  if (pending.kind === "shop") return { ...pending, offers: pending.offers.slice() };
  if (pending.kind === "chest") return { kind: "chest", chests: pending.chests.slice() };
  return { ...pending };
}

// Deep-clone game state so reducers never mutate the input
export function cloneState(state: GameState): GameState {
  return {
    seed: state.seed,
    rngState: state.rngState,
    seq: state.seq,
    mode: state.mode,
    phase: state.phase,
    round: state.round,
    month: state.month,
    maxRounds: state.maxRounds,
    currentPlayer: state.currentPlayer,
    players: state.players.map(clonePlayer),
    properties: state.properties.map((prop: PropertyState) => ({ ...prop })),
    pending: clonePending(state.pending),
    winnerIds: state.winnerIds.slice(),
    lastDice: state.lastDice.slice(),
    lastSteps: state.lastSteps,
    remainingSteps: state.remainingSteps,
    pendingStepInterrupt: state.pendingStepInterrupt,
    turnSerial: state.turnSerial,
    dongfangUnlocked: state.dongfangUnlocked,
    stepControl: state.stepControl,
    debugCheats: state.debugCheats,
    onlineRoom: state.onlineRoom,
    boardId: state.boardId,
    debugRoll: state.debugRoll,
    forcedShopItem: state.forcedShopItem ?? null,
    saodisengNode: state.saodisengNode,
    roadItems: state.roadItems.map((item) => ({ ...item })),
    pouches: state.pouches.map((pouch) => ({ ...pouch })),
    coins: (state.coins ?? []).slice(),
    dayEvent: state.dayEvent ? { ...state.dayEvent } : null,
    endReason: state.endReason ?? null,
    roadblockNode: state.roadblockNode,
    roadblockOwner: state.roadblockOwner,
    chestOpenedThisStep: state.chestOpenedThisStep,
    log: state.log.slice(),
  };
}

// Round silver to a whole number and reject non-finite values
export function silver(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}
