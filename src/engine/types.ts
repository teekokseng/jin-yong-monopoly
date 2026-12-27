// Core game types for 金庸大富翁. Pure data, no DOM.

export type HeroId =
  | "guojing"
  | "huangrong"
  | "yangguo"
  | "linghuchong"
  | "weixiaobao"
  | "zhangwuji"
  | "dongfang";

export type ItemId =
  | "control_dice"
  | "qinggong_shoes"
  | "turtle_breath"
  | "acupoint"
  | "soft_armor"
  | "star_absorb"
  | "heaven_shift"
  | "five_poison"
  | "equalize_wealth"
  | "dragon_palm"
  | "disguise_buy"
  | "jade_honey"
  | "dog_beating"
  | "iron_shirt"
  | "alliance_token";

export type TurnPhase =
  | "PRE_ROLL"
  | "AWAITING_ROLL"
  | "RESOLVING_LAND"
  | "AWAITING_CHOICE"
  | "CHECK_BANKRUPTCY"
  | "GAME_OVER";

export type GameMode = "quick" | "bankruptcy";

export type TileKind =
  | "start"
  | "property"
  | "shop"
  | "station"
  | "villain"
  | "minigame"
  | "shrine"
  | "huashan"
  | "blackshop"
  | "bank";

export type DistrictId = "A" | "B" | "C" | "D";

export type Expression = "idle" | "happy" | "shocked" | "dizzy";

export type ShrineId =
  | "saodiseng"
  | "beggar"
  | "huashan_cave"
  | "gaibang"
  | "peach_array"
  | "bounty"
  | "auction"
  | "zijin";

export type MiniGameId = "lingbo" | "luding";

export type PulseGrade = "gold" | "green" | "miss";

export type LudingBet = "big" | "small" | "triple";

export type BankActionKind = "deposit" | "withdraw" | "half" | "all_in" | "all_out" | "done";

export type StationActionKind = "warp" | "rest";

export interface TileDef {
  index: number;
  name: string;
  kind: TileKind;
  district?: DistrictId;
  price?: number;
  col: number;
  row: number;
}

export interface HeroDef {
  id: HeroId;
  name: string;
  title: string;
  startCash: number;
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
  text: string;
  needsTarget: "none" | "rival" | "rival_or_self" | "tile" | "dice" | "own_tile";
}

export interface ShrineChoiceDef {
  id: string;
  label: string;
  hint: string;
}

export interface ShrineDef {
  id: ShrineId;
  name: string;
  highStakes: boolean;
  intro: string;
  choices: [ShrineChoiceDef, ShrineChoiceDef, ShrineChoiceDef];
}

export interface PlayerState {
  id: number;
  heroId: HeroId;
  name: string;
  isAI: boolean;
  cash: number;
  bank: number;
  position: number;
  items: ItemId[];
  alive: boolean;
  stunned: number;
  turnsTaken: number;
  laps: number;
  rentImmuneTurns: number;
  nextRollForced: number | null;
  poisonTurns: number;
  cannotUseItems: boolean;
  hungryPenalty: boolean;
  doubleDiceArmed: boolean;
  shoesArmed: boolean;
  controlArmed: number | null;
  skipTurn: boolean;
  bonusSteps: number;
  expression: Expression;
  banter: string;
  tilesBought: number;
  tollsPaid: number;
  tollsEarned: number;
}

export interface TileState {
  index: number;
  owner: number | null;
  level: number;
  invested: number;
  poisonOwner: number | null;
  ironTurns: number;
  ironOwner: number | null;
}

export type PendingChoice =
  | { kind: "buy"; tile: number; price: number }
  | { kind: "upgrade"; tile: number; cost: number; nextLevel: number }
  | { kind: "shop"; offers: ItemId[] }
  | { kind: "station" }
  | { kind: "bank" }
  | { kind: "shrine"; shrineId: ShrineId; tile: number }
  | { kind: "minigame"; game: MiniGameId; tile: number };

export interface GameState {
  seed: number;
  rngState: number;
  seq: number;
  mode: GameMode;
  phase: TurnPhase;
  round: number;
  maxRounds: number | null;
  currentPlayer: number;
  players: PlayerState[];
  tiles: TileState[];
  pending: PendingChoice | null;
  winnerIds: number[];
  lastDice: number[];
  lastSteps: number;
  turnSerial: number;
  dongfangUnlocked: boolean;
  log: string[];
}

export type GameCommand =
  | { type: "USE_ITEM"; playerId: number; itemId: ItemId; targetPlayerId?: number; targetTile?: number; diceValue?: number }
  | { type: "USE_HERO_SKILL"; playerId: number }
  | { type: "ROLL_DICE"; playerId: number }
  | { type: "BUY_PROPERTY"; playerId: number; accept: boolean }
  | { type: "UPGRADE_PROPERTY"; playerId: number; accept: boolean }
  | { type: "BANK_ACTION"; playerId: number; action: BankActionKind; amount?: number }
  | { type: "SHOP_BUY"; playerId: number; itemId: ItemId | null }
  | { type: "STATION_ACTION"; playerId: number; action: StationActionKind; tile?: number }
  | { type: "SHRINE_CHOICE"; playerId: number; choice: 0 | 1 | 2 }
  | { type: "MINIGAME_COMPLETE"; playerId: number; pulses?: PulseGrade[]; stake?: number; bet?: LudingBet }
  | { type: "SUBMIT_CHEAT"; code: string; playerId?: number }
  | { type: "END_TURN"; playerId: number };

export interface GameEvent {
  seq: number;
  type: string;
  message: string;
  playerId?: number;
  tile?: number;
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
  players: PlayerSetup[];
  dongfangUnlocked?: boolean;
}
