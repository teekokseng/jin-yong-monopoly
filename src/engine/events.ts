import type { GameEvent, GameState } from "./types.ts";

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

// Deep-clone game state so reducers never mutate the input
export function cloneState(state: GameState): GameState {
  return {
    seed: state.seed,
    rngState: state.rngState,
    seq: state.seq,
    mode: state.mode,
    phase: state.phase,
    round: state.round,
    maxRounds: state.maxRounds,
    currentPlayer: state.currentPlayer,
    players: state.players.map((p) => ({ ...p, items: p.items.slice() })),
    tiles: state.tiles.map((t) => ({ ...t })),
    pending: state.pending
      ? state.pending.kind === "shop"
        ? { kind: "shop", offers: state.pending.offers.slice() }
        : { ...state.pending }
      : null,
    winnerIds: state.winnerIds.slice(),
    lastDice: state.lastDice.slice(),
    lastSteps: state.lastSteps,
    turnSerial: state.turnSerial,
    dongfangUnlocked: state.dongfangUnlocked,
    log: state.log.slice(),
  };
}

// Round silver to a whole number and reject non-finite values
export function silver(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}
