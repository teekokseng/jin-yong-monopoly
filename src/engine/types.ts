// Core game types for 金庸大富翁 v2. Pure data, no DOM.

import type { DistrictId, ZoneId } from "../data/mapV2.ts";

export type HeroId =
  | "guojing"
  | "huangrong"
  | "yangguo"
  | "linghuchong"
  | "weixiaobao"
  | "zhangwuji"
  | "dongfang";

export type ItemId =
  | "teleport"
  | "fly_cloud"
  | "clone_split"
  | "reverse_rent"
  | "roadblock"
  | "time_bomb"
  | "finger_snipe"
  | "sleep_spell"
  | "control_dice"
  | "equalize_cash"
  | "swap_pos"
  | "demon_edict"
  | "shrink_bone";

export type TurnPhase =
  | "PRE_ROLL"
  | "MOVING"
  | "AWAITING_DIRECTION"
  | "AWAITING_PASS_BANK"
  | "AWAITING_PASS_SHOP"
  | "AWAITING_CHEST"
  | "AWAITING_LAND_CHOICE"
  | "AWAITING_MINIGAME"
  | "AWAITING_JAIL"
  | "AWAITING_PARRY"
  | "CHECK_BANKRUPTCY"
  | "TURN_END"
  | "GAME_OVER";

// calendar is the mode the title screen starts; the other two only resume older saves
export type GameMode = "quick" | "bankruptcy" | "calendar";

// Why a match ended: the days ran out, one hero was left, a goal was met, or a quick match saw a bankruptcy
export type EndReason = "time" | "last" | "goal" | "bankrupt";

// A weekend event pauses the day and hands the choice to one seat; resumeSeat then opens the day
export interface DayEvent {
  kind: "contest" | "sage";
  resumeSeat: number;
}

export type Expression = "idle" | "happy" | "shocked" | "dizzy";

export type MiniGameId = "catch_gold" | "flag_reflex" | "qinggong_sprint";

export type ChestKind =
  | "treasure"
  | "upgrade_all"
  | "three_items"
  | "warp_heaven"
  | "equalize"
  | "to_valley"
  | "laowantong"
  | "shuffle_all";

export type BankMode = "DEPOSIT" | "WITHDRAW" | "SKIP";

export type ShopAction = "BUY" | "SELL" | "SKIP";

export type EdictMode = "demolish" | "buy";

export interface HeroDef {
  id: HeroId;
  name: string;
  title: string;
  startCash: number;
  startBank: number;
  startItems: ItemId[];
  itemSlots: number;
  hidden: boolean;
  buffName: string;
  buffText: string;
  debuffName: string;
  debuffText: string;
  color: string;
  banter: string[];
}

export interface ItemDef {
  id: ItemId;
  name: string;
  price: number;
  sellPrice: number;
  text: string;
  needsTarget: "none" | "rival" | "tile" | "dice" | "rival_or_tile";
}

export interface PlayerState {
  id: number;
  heroId: HeroId;
  name: string;
  isAI: boolean;
  cash: number;
  bank: number;
  nodeId: string;
  zone: ZoneId;
  lastNodeId: string | null;
  items: ItemId[];
  alive: boolean;
  turnsTaken: number;
  sleepTurns: number;
  jailTurns: number;
  flyTurns: number;
  cloneTurns: number;
  reverseTurns: number;
  bombTurns: number;
  controlSteps: number | null;
  unluckyTurns: number;
  expression: Expression;
  banter: string;
  tilesBought: number;
  tollsPaid: number;
  tollsEarned: number;
  coins: number;
  // 内力 lights on the dice machines; missing in older saves
  charge?: number;
}

export interface PropertyState {
  nodeId: string;
  owner: number | null;
  level: number;
  invested: number;
}

export interface RoadItem {
  nodeId: string;
  itemId: ItemId;
}

export interface RoadPouch {
  nodeId: string;
  amount: number;
}

export type PendingChoice =
  | { kind: "direction"; choices: string[] }
  | { kind: "bank" }
  | { kind: "shop"; offers: ItemId[]; bought: boolean; sold: boolean }
  | { kind: "chest"; chests: ChestKind[] }
  | { kind: "buy"; nodeId: string; price: number }
  | { kind: "upgrade"; nodeId: string; cost: number; nextLevel: number; maxLevels: number }
  | { kind: "minigame"; gameId: MiniGameId; nodeId: string }
  | { kind: "parry"; nodeId: string; ownerId: number; toll: number }
  | { kind: "jail_escape" };

// How cleanly the dice needle was stopped
export type AimGrip = "sharp" | "close" | "loose";

// Ways to throw: two machines, and the plain aiming bar
export type MachineId = "wheel" | "pachislot" | "bar";

// How a machine stopped, and which number the player was going for
export interface Spin {
  machine: "wheel" | "pachislot";
  goal: number;
  symbols: string[];
  // Wheel only: gongs rung, the gold ball, and silver doubled by the ×2 slot
  gongs?: number;
  gold?: boolean;
  double?: boolean;
}

// How a dodge at a rival's gate went; none means the player let it pass
export type ParryGrade = "perfect" | "good" | "none" | "miss";

export interface GameState {
  seed: number;
  rngState: number;
  seq: number;
  mode: GameMode;
  phase: TurnPhase;
  round: number;
  month: number;
  maxRounds: number | null;
  currentPlayer: number;
  players: PlayerState[];
  properties: PropertyState[];
  pending: PendingChoice | null;
  winnerIds: number[];
  lastDice: number[];
  lastSteps: number;
  remainingSteps: number;
  pendingStepInterrupt: string | null;
  turnSerial: number;
  dongfangUnlocked: boolean;
  stepControl: boolean;
  debugCheats: boolean;
  onlineRoom: boolean;
  boardId: "v3" | "v4" | "v5";
  debugRoll: number | null;
  forcedShopItem: ItemId | null;
  saodisengNode: string;
  roadItems: RoadItem[];
  pouches: RoadPouch[];
  coins: string[];
  dayEvent: DayEvent | null;
  endReason: EndReason | null;
  roadblockNode: string | null;
  roadblockOwner: number | null;
  chestOpenedThisStep: boolean;
  // Shared pot of the dice machines, and how the last one stopped; missing in older saves
  jackpot?: number;
  lastSpin?: Spin | null;
  log: string[];
}

export type GameCommand =
  | {
      type: "USE_ITEM";
      playerId?: number;
      itemId: ItemId;
      targetPlayerId?: number;
      targetNodeId?: string;
      chosenSteps?: number;
      edictMode?: EdictMode;
    }
  | { type: "ROLL_DICE"; playerId?: number; cheatSteps?: number; aim?: number; grip?: AimGrip; spin?: Spin }
  | { type: "PARRY"; playerId?: number; grade: ParryGrade }
  | { type: "CHOOSE_DIRECTION"; playerId?: number; nextNodeId: string }
  | { type: "PASS_BANK"; playerId?: number; mode: BankMode; amount?: number }
  | { type: "PASS_BANK_ACTION"; playerId?: number; mode: BankMode; amount?: number }
  | { type: "PASS_SHOP"; playerId?: number; action: ShopAction; itemId?: ItemId }
  | { type: "PASS_SHOP_ACTION"; playerId?: number; action: ShopAction; itemId?: ItemId }
  | { type: "BUY_OR_UPGRADE"; playerId?: number; accept: boolean; levels?: 1 | 2 }
  | { type: "PICK_CHEST"; playerId?: number; index: 0 | 1 | 2 }
  | { type: "CHEST_PICK"; playerId?: number; index: 0 | 1 | 2 }
  | { type: "MINIGAME_COMPLETE"; playerId?: number; gameId?: MiniGameId; rankings?: string[] }
  | { type: "MINIGAME_RESULT"; playerId?: number; gameId?: MiniGameId; rankings?: string[] }
  | { type: "SUBMIT_CHEAT"; code: string; playerId?: number }
  | { type: "JAIL_ESCAPE"; playerId?: number; accept: boolean };

export interface GameEvent {
  seq: number;
  type: string;
  message: string;
  playerId?: number;
  nodeId?: string;
  amount?: number;
  itemId?: ItemId;
}

export interface CommandResult {
  state: GameState;
  events: GameEvent[];
}

export interface PlayerSetup {
  heroId: HeroId;
  isAI: boolean;
  name?: string;
}

export interface CreateGameOptions {
  seed: number;
  mode: GameMode;
  days?: number | null;
  players: PlayerSetup[];
  dongfangUnlocked?: boolean;
  debugCheats?: boolean;
  onlineRoom?: boolean;
  boardId?: "v3" | "v4" | "v5";
}

export type { DistrictId, ZoneId };
