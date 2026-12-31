import { heroById } from "../data/characters.ts";
import { ITEM_IDS } from "../data/items.ts";
import { activateBoard, boardIdFromSaved, defaultBoardId } from "../data/board.ts";
import { MAP_V2, saodisengNodeId, startNodeId } from "../data/mapV2.ts";
import { DEFAULT_MATCH_DAYS, isCalendar, layOpeningCoins } from "./calendar.ts";
import { pickOne, seedRng, shuffle } from "./rng.ts";
import { OPENING_ITEMS } from "./skill.ts";
import type { CreateGameOptions, GameState, ItemId, PlayerState, PropertyState } from "./types.ts";

// Build a fresh player from a hero and seat
export function makePlayer(id: number, heroId: PlayerState["heroId"], isAI: boolean, name: string | undefined, rng: { rngState: number }): PlayerState {
  const hero = heroById(heroId);
  const items: ItemId[] = hero.startItems.slice();
  if (heroId === "linghuchong") {
    for (let i = 0; i < 3; i++) items.push(pickOne(rng, ITEM_IDS));
  }
  return {
    id,
    heroId,
    name: name ?? hero.name,
    isAI,
    cash: hero.startCash,
    bank: hero.startBank,
    nodeId: startNodeId(),
    zone: "main",
    lastNodeId: null,
    items,
    alive: true,
    turnsTaken: 0,
    sleepTurns: 0,
    jailTurns: 0,
    flyTurns: 0,
    cloneTurns: 0,
    reverseTurns: 0,
    bombTurns: 0,
    controlSteps: null,
    unluckyTurns: 0,
    expression: "idle",
    banter: hero.banter[0]!,
    tilesBought: 0,
    tollsPaid: 0,
    tollsEarned: 0,
    coins: 0,
  };
}

// Empty property plots for every buyable node
export function makeProperties(): PropertyState[] {
  return MAP_V2.filter((node) => node.type === "property").map((node) => ({
    nodeId: node.id,
    owner: null,
    level: 0,
    invested: 0,
  }));
}

// Create a new match. The first living seat starts in PRE_ROLL.
export function createGame(options: CreateGameOptions): GameState {
  if (options.players.length < 1 || options.players.length > 4) {
    throw new Error("players must be 1-4");
  }
  const boardId = options.boardId ? boardIdFromSaved(options) : defaultBoardId;
  activateBoard(boardId);
  const rng = { rngState: seedRng(options.seed) };
  const players = options.players.map((seat, id) => makePlayer(id, seat.heroId, seat.isAI, seat.name, rng));
  const state: GameState = {
    seed: options.seed,
    rngState: rng.rngState,
    seq: 0,
    mode: options.mode,
    phase: "PRE_ROLL",
    round: 1,
    month: 1,
    maxRounds: options.mode === "calendar" ? (options.days === undefined ? DEFAULT_MATCH_DAYS : options.days) : 20,
    currentPlayer: 0,
    players,
    properties: makeProperties(),
    pending: null,
    winnerIds: [],
    lastDice: [],
    lastSteps: 0,
    remainingSteps: 0,
    pendingStepInterrupt: null,
    turnSerial: 1,
    dongfangUnlocked: Boolean(options.dongfangUnlocked),
    stepControl: false,
    debugCheats: Boolean(options.debugCheats) && !options.onlineRoom,
    onlineRoom: Boolean(options.onlineRoom),
    boardId,
    debugRoll: null,
    forcedShopItem: null,
    saodisengNode: saodisengNodeId(),
    roadItems: [],
    pouches: [],
    coins: [],
    dayEvent: null,
    endReason: null,
    roadblockNode: null,
    roadblockOwner: null,
    chestOpenedThisStep: false,
    log: ["襄阳城门大开，江湖大富翁开局。"],
  };
  if (isCalendar(state)) {
    layOpeningCoins(state);
    // Two tricks up every sleeve, so the first turn already holds a choice
    for (const player of state.players) {
      for (const itemId of shuffle(state, OPENING_ITEMS)) if (player.items.length < 2) player.items.push(itemId);
    }
  }
  return state;
}

// Build a custom state for tests without going through the title screen
export function scenario(base: GameState, patch: Partial<GameState>): GameState {
  return { ...base, ...patch };
}
