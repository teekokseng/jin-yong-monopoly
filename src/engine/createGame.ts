import { heroById } from "../data/characters.ts";
import { MAP_V1 } from "../data/mapV1.ts";
import { seedRng } from "./rng.ts";
import type { CreateGameOptions, GameState, PlayerState, TileState } from "./types.ts";

// Build a fresh player from a hero and seat
export function makePlayer(id: number, heroId: PlayerState["heroId"], isAI: boolean, name?: string): PlayerState {
  const hero = heroById(heroId);
  return {
    id,
    heroId,
    name: name ?? hero.name,
    isAI,
    cash: hero.startCash,
    bank: 0,
    position: 0,
    items: hero.startItems.slice(),
    alive: true,
    stunned: 0,
    turnsTaken: 0,
    laps: 0,
    rentImmuneTurns: 0,
    nextRollForced: null,
    poisonTurns: 0,
    cannotUseItems: false,
    hungryPenalty: false,
    doubleDiceArmed: false,
    shoesArmed: false,
    controlArmed: null,
    skipTurn: false,
    bonusSteps: 0,
    expression: "idle",
    banter: hero.banter[0]!,
    tilesBought: 0,
    tollsPaid: 0,
    tollsEarned: 0,
  };
}

// Empty board matching the 28-tile map
export function makeTiles(): TileState[] {
  return MAP_V1.map((tile) => ({
    index: tile.index,
    owner: null,
    level: 0,
    invested: 0,
    poisonOwner: null,
    ironTurns: 0,
    ironOwner: null,
  }));
}

// Create a new match. The first living seat starts in PRE_ROLL.
export function createGame(options: CreateGameOptions): GameState {
  if (options.players.length < 1 || options.players.length > 4) {
    throw new Error("players must be 1-4");
  }
  const players = options.players.map((seat, id) => makePlayer(id, seat.heroId, seat.isAI, seat.name));
  const state: GameState = {
    seed: options.seed,
    rngState: seedRng(options.seed),
    seq: 0,
    mode: options.mode,
    phase: "PRE_ROLL",
    round: 1,
    maxRounds: options.mode === "quick" ? 30 : null,
    currentPlayer: 0,
    players,
    tiles: makeTiles(),
    pending: null,
    winnerIds: [],
    lastDice: [],
    lastSteps: 0,
    turnSerial: 1,
    dongfangUnlocked: Boolean(options.dongfangUnlocked),
    log: ["襄阳城门大开，江湖大富翁开局。"],
  };
  return state;
}

// Build a custom state for tests without going through the title screen
export function scenario(base: GameState, patch: Partial<GameState>): GameState {
  return { ...structuredClone(base), ...patch };
}
