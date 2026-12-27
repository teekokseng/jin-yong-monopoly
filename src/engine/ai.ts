import { tileDef, UPGRADE_RATE } from "../data/mapV1.ts";
import { itemById } from "../data/items.ts";
import { buyCost, computeToll, netWorth, upgradeCost } from "./characters.ts";
import type { GameCommand, GameState, ItemId, PlayerState } from "./types.ts";

// Choose one legal command for the current AI seat. Must stay well under 1ms.
export function chooseAiCommand(state: GameState): GameCommand {
  const player = state.players[state.currentPlayer]!;
  const pid = player.id;

  if (state.phase === "AWAITING_CHOICE" && state.pending) {
    return choosePending(state, player);
  }

  if (state.phase === "PRE_ROLL" || state.phase === "AWAITING_ROLL") {
    const itemCmd = chooseItem(state, player);
    if (itemCmd) return itemCmd;
    if (player.heroId === "yangguo" && player.turnsTaken % 3 === 0 && !player.doubleDiceArmed) {
      return { type: "USE_HERO_SKILL", playerId: pid };
    }
    return { type: "ROLL_DICE", playerId: pid };
  }

  return { type: "END_TURN", playerId: pid };
}

// Resolve buy, upgrade, shop, bank, station, shrine, or mini-game
function choosePending(state: GameState, player: PlayerState): GameCommand {
  const pending = state.pending!;
  const pid = player.id;
  if (pending.kind === "buy") {
    const reserve = state.mode === "bankruptcy" ? 600 : 1400;
    const accept = player.cash >= pending.price && player.cash - pending.price >= reserve;
    return { type: "BUY_PROPERTY", playerId: pid, accept };
  }
  if (pending.kind === "upgrade") {
    const cushion = state.mode === "bankruptcy" ? 400 : 1200;
    const accept = pending.cost > 0 && player.cash - pending.cost >= cushion;
    return { type: "UPGRADE_PROPERTY", playerId: pid, accept };
  }
  if (pending.kind === "shop") {
    const affordable = pending.offers
      .map((id) => ({ id, price: shopPrice(player, id) }))
      .filter((offer) => player.cash >= offer.price + 800 && player.items.length < (player.heroId === "dongfang" ? 6 : 4))
      .sort((a, b) => b.price - a.price);
    return { type: "SHOP_BUY", playerId: pid, itemId: affordable[0]?.id ?? null };
  }
  if (pending.kind === "bank") {
    if (player.cash > 6000) return { type: "BANK_ACTION", playerId: pid, action: "half" };
    if (player.cash < 1200 && player.bank >= 1000) return { type: "BANK_ACTION", playerId: pid, action: "withdraw", amount: 1000 };
    return { type: "BANK_ACTION", playerId: pid, action: "done" };
  }
  if (pending.kind === "station") {
    const target = bestWarp(state, player);
    if (target !== null && player.cash >= 2500) return { type: "STATION_ACTION", playerId: pid, action: "warp", tile: target };
    return { type: "STATION_ACTION", playerId: pid, action: "rest" };
  }
  if (pending.kind === "shrine") {
    return { type: "SHRINE_CHOICE", playerId: pid, choice: shrinePick(state, player) };
  }
  if (pending.kind === "minigame") {
    if (pending.game === "lingbo") return { type: "MINIGAME_COMPLETE", playerId: pid };
    const stake = player.cash >= 4000 ? 1000 : player.cash >= 500 ? 500 : 0;
    return { type: "MINIGAME_COMPLETE", playerId: pid, stake, bet: player.cash >= 8000 ? "triple" : "big" };
  }
  return { type: "END_TURN", playerId: pid };
}

// Shop price after 黄蓉 discount
function shopPrice(player: PlayerState, id: ItemId): number {
  const price = itemById(id).price;
  return player.heroId === "huangrong" ? Math.round(price * 0.75) : price;
}

// Prefer an unowned expensive tile a short warp away
function bestWarp(state: GameState, player: PlayerState): number | null {
  let best: number | null = null;
  let bestPrice = 0;
  for (const tile of state.tiles) {
    const def = tileDef(tile.index);
    if (def.kind !== "property" || tile.owner !== null) continue;
    if ((def.price ?? 0) > bestPrice) {
      bestPrice = def.price ?? 0;
      best = tile.index;
    }
  }
  void player;
  return best;
}

// Pick a shrine option the hero can afford
function shrinePick(state: GameState, player: PlayerState): 0 | 1 | 2 {
  const id = state.pending && state.pending.kind === "shrine" ? state.pending.shrineId : "saodiseng";
  if (id === "huashan_cave") return player.cash > 4000 ? 0 : 1;
  if (id === "auction") return player.cash >= 2000 ? 0 : player.cash >= 800 ? 1 : 2;
  if (id === "beggar") return player.cash >= 300 ? 0 : 2;
  if (id === "gaibang") return player.cash >= 1000 ? 0 : player.cash >= 300 ? 1 : 2;
  if (id === "peach_array") return player.cash >= 600 ? 1 : 2;
  if (id === "zijin") return 0;
  if (id === "bounty") return 1;
  if (id === "saodiseng") return 0;
  return 2;
}

// Use a strong item when the board state rewards it
function chooseItem(state: GameState, player: PlayerState): GameCommand | null {
  if (player.cannotUseItems || player.items.length === 0) return null;
  const pid = player.id;
  const rival = richestThreat(state, player);
  if (player.items.includes("jade_honey") && (player.poisonTurns > 0 || player.stunned > 0 || player.hungryPenalty)) {
    return { type: "USE_ITEM", playerId: pid, itemId: "jade_honey" };
  }
  if (player.items.includes("control_dice") && player.controlArmed === null) {
    const face = faceTowardValue(state, player);
    return { type: "USE_ITEM", playerId: pid, itemId: "control_dice", diceValue: face };
  }
  if (player.items.includes("star_absorb") && rival && rival.cash >= 1500) {
    return { type: "USE_ITEM", playerId: pid, itemId: "star_absorb", targetPlayerId: rival.id };
  }
  if (player.items.includes("acupoint") && rival) {
    return { type: "USE_ITEM", playerId: pid, itemId: "acupoint", targetPlayerId: rival.id };
  }
  if (player.items.includes("alliance_token")) {
    return { type: "USE_ITEM", playerId: pid, itemId: "alliance_token" };
  }
  if (player.items.includes("dog_beating") && player.rentImmuneTurns <= 0) {
    return { type: "USE_ITEM", playerId: pid, itemId: "dog_beating" };
  }
  if (player.items.includes("qinggong_shoes") && !player.shoesArmed) {
    return { type: "USE_ITEM", playerId: pid, itemId: "qinggong_shoes" };
  }
  if (player.items.includes("equalize_wealth")) {
    const avg = state.players.filter((p) => p.alive).reduce((s, p) => s + p.cash, 0) / state.players.filter((p) => p.alive).length;
    if (player.cash + 800 < avg) return { type: "USE_ITEM", playerId: pid, itemId: "equalize_wealth" };
  }
  if (player.items.includes("dragon_palm")) {
    const tile = state.tiles.find((t) => t.owner !== null && t.owner !== pid && t.level > 0 && t.ironTurns <= 0);
    if (tile) return { type: "USE_ITEM", playerId: pid, itemId: "dragon_palm", targetTile: tile.index };
  }
  if (player.items.includes("turtle_breath") && rival) {
    return { type: "USE_ITEM", playerId: pid, itemId: "turtle_breath", targetPlayerId: rival.id };
  }
  if (player.items.includes("five_poison")) {
    return { type: "USE_ITEM", playerId: pid, itemId: "five_poison" };
  }
  if (player.items.includes("iron_shirt")) {
    const mine = state.tiles.find((t) => t.owner === pid && t.ironTurns <= 0);
    if (mine) return { type: "USE_ITEM", playerId: pid, itemId: "iron_shirt", targetTile: mine.index };
  }
  return null;
}

// Richest living rival by net worth
function richestThreat(state: GameState, player: PlayerState): PlayerState | null {
  let best: PlayerState | null = null;
  for (const p of state.players) {
    if (!p.alive || p.id === player.id) continue;
    if (!best || netWorth(state, p) > netWorth(state, best)) best = p;
  }
  return best;
}

// Pick a control-dice face that lands on an unowned property when possible
function faceTowardValue(state: GameState, player: PlayerState): number {
  for (let face = 6; face >= 1; face--) {
    const dest = (player.position + face) % 28;
    const tile = state.tiles[dest]!;
    const def = tileDef(dest);
    if (def.kind === "property" && tile.owner === null) return face;
    if (def.kind === "start" || def.kind === "bank") return face;
  }
  return 6;
}

// Exported for tests that want the raw toll a landing would charge
export function previewToll(state: GameState, payerId: number, tile: number): number {
  return computeToll(state, state.players[payerId]!, tile);
}

void buyCost;
void upgradeCost;
void UPGRADE_RATE;
