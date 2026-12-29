import { itemById } from "../data/items.ts";
import { nodeById } from "../data/mapV2.ts";
import { buyCost, computeToll, isLastPlace, netWorth, propertyAt, upgradeCost } from "./characters.ts";
import { hopDistance } from "./graph.ts";
import type { GameCommand, GameState, ItemId, PlayerState } from "./types.ts";

// Choose one legal command for the current AI seat
export function chooseAiCommand(state: GameState): GameCommand {
  const player = state.players[state.currentPlayer]!;
  const pid = player.id;

  if (state.phase === "AWAITING_DIRECTION" && state.pending?.kind === "direction") {
    return { type: "CHOOSE_DIRECTION", playerId: pid, nextNodeId: pickFork(state, player, state.pending.choices) };
  }
  if (state.phase === "AWAITING_PASS_BANK") {
    if (player.cash > 1200) return { type: "PASS_BANK", playerId: pid, mode: "DEPOSIT", amount: Math.floor(player.cash / 2) };
    if (player.cash < 280 && player.bank >= 200) return { type: "PASS_BANK", playerId: pid, mode: "WITHDRAW", amount: 200 };
    return { type: "PASS_BANK", playerId: pid, mode: "SKIP" };
  }
  if (state.phase === "AWAITING_PASS_SHOP" && state.pending?.kind === "shop") {
    const pending = state.pending;
    if (!pending.bought) {
      const offer = pending.offers.find((id) => player.cash >= shopPrice(player, id) + 180 && player.items.length < (player.heroId === "dongfang" ? 6 : 4));
      if (offer) return { type: "PASS_SHOP", playerId: pid, action: "BUY", itemId: offer };
    }
    if (!pending.sold && player.items.includes("fly_cloud") && player.cash < 400) {
      return { type: "PASS_SHOP", playerId: pid, action: "SELL", itemId: "fly_cloud" };
    }
    return { type: "PASS_SHOP", playerId: pid, action: "SKIP" };
  }
  if (state.phase === "AWAITING_CHEST") {
    return { type: "PICK_CHEST", playerId: pid, index: 0 };
  }
  if (state.phase === "AWAITING_LAND_CHOICE" && state.pending) {
    if (state.pending.kind === "buy") {
      const accept = player.cash >= state.pending.price + 160;
      return { type: "BUY_OR_UPGRADE", playerId: pid, accept };
    }
    if (state.pending.kind === "upgrade") {
      const accept = player.cash >= state.pending.cost + 140;
      const levels = accept && state.pending.maxLevels >= 2 && player.cash >= state.pending.cost * 2 + 140 ? 2 : 1;
      return { type: "BUY_OR_UPGRADE", playerId: pid, accept, levels };
    }
  }
  if (state.phase === "AWAITING_MINIGAME") {
    return { type: "MINIGAME_COMPLETE", playerId: pid };
  }
  if (state.phase === "AWAITING_JAIL") {
    return { type: "JAIL_ESCAPE", playerId: pid, accept: true };
  }
  if (state.phase === "PRE_ROLL") {
    const itemCmd = chooseItem(state, player);
    if (itemCmd) return itemCmd;
    return { type: "ROLL_DICE", playerId: pid };
  }
  return { type: "ROLL_DICE", playerId: pid };
}

// Shop price after 黄蓉 discount
function shopPrice(player: PlayerState, id: ItemId): number {
  const price = itemById(id).price;
  return player.heroId === "huangrong" ? Math.round(price * 0.75) : price;
}

// Score a fork by 3-step lookahead
function pickFork(state: GameState, player: PlayerState, choices: string[]): string {
  let best = choices[0]!;
  let bestScore = -1e9;
  for (const choice of choices) {
    const score = scorePath(state, player, choice, 3);
    if (score > bestScore) {
      bestScore = score;
      best = choice;
    }
  }
  return best;
}

// Heuristic value of walking toward a node
function scorePath(state: GameState, player: PlayerState, startId: string, depth: number): number {
  let score = scoreNode(state, player, startId);
  if (depth <= 1) return score;
  const node = nodeById(startId);
  for (const next of node.neighbors) {
    if (next === player.nodeId) continue;
    score += scorePath(state, player, next, depth - 1) * 0.35;
  }
  return score;
}

// Immediate desirability of a node for this hero
function scoreNode(state: GameState, player: PlayerState, nodeId: string): number {
  const node = nodeById(nodeId);
  let score = 0;
  if (node.type === "bank" && player.cash > 1200) score += 40;
  if (node.type === "shop") score += 18;
  if (node.type === "trap") score -= 50;
  if (node.type === "heaven_gate") score += isLastPlace(state, player) ? 80 : -20;
  if (node.type === "minigame" || node.type === "shrine") score += 12;
  if (state.roadItems.some((item) => item.nodeId === nodeId)) score += 22;
  if (state.saodisengNode === nodeId) score += 10;
  const prop = propertyAt(state, nodeId);
  if (prop) {
    if (prop.owner === null) score += 16 + (node.basePrice ?? 0) / 40;
    else if (prop.owner === player.id) score += 8;
    else score -= computeToll(state, player, prop) / 12;
  }
  return score;
}

// Use a strong item when the board state rewards it
function chooseItem(state: GameState, player: PlayerState): GameCommand | null {
  if (player.zone === "unlucky" && player.heroId !== "zhangwuji") return null;
  if (player.items.length === 0) return null;
  const pid = player.id;
  const rival = richestThreat(state, player);
  if (player.items.includes("fly_cloud") && player.flyTurns <= 0) {
    return { type: "USE_ITEM", playerId: pid, itemId: "fly_cloud" };
  }
  if (player.items.includes("control_dice") && player.controlSteps === null) {
    const max = player.zone === "heaven" ? 2 : player.zone === "unlucky" || (player.heroId === "yangguo" && player.turnsTaken % 4 === 0) ? 3 : player.heroId === "dongfang" ? 8 : 6;
    return { type: "USE_ITEM", playerId: pid, itemId: "control_dice", chosenSteps: max };
  }
  if (player.items.includes("clone_split") && player.cloneTurns <= 0) {
    return { type: "USE_ITEM", playerId: pid, itemId: "clone_split" };
  }
  if (player.items.includes("reverse_rent") && player.reverseTurns <= 0) {
    return { type: "USE_ITEM", playerId: pid, itemId: "reverse_rent" };
  }
  if (rival && player.items.includes("sleep_spell") && canAttack(player, rival)) {
    return { type: "USE_ITEM", playerId: pid, itemId: "sleep_spell", targetPlayerId: rival.id };
  }
  if (rival && player.items.includes("time_bomb") && rival.bombTurns <= 0 && canAttack(player, rival)) {
    return { type: "USE_ITEM", playerId: pid, itemId: "time_bomb", targetPlayerId: rival.id };
  }
  if (rival && player.items.includes("finger_snipe") && canAttack(player, rival) && hopDistance(player.nodeId, rival.nodeId) <= 6) {
    return { type: "USE_ITEM", playerId: pid, itemId: "finger_snipe", targetPlayerId: rival.id };
  }
  if (rival && player.items.includes("swap_pos") && canAttack(player, rival) && netWorth(state, rival) > netWorth(state, player) + 400) {
    return { type: "USE_ITEM", playerId: pid, itemId: "swap_pos", targetPlayerId: rival.id };
  }
  if (player.items.includes("equalize_cash")) {
    const living = state.players.filter((entry) => entry.alive);
    const avg = living.reduce((sum, entry) => sum + entry.cash, 0) / living.length;
    if (player.cash + 200 < avg) return { type: "USE_ITEM", playerId: pid, itemId: "equalize_cash" };
  }
  if (rival && player.items.includes("demon_edict") && canAttack(player, rival)) {
    const building = state.properties.find((prop) => prop.owner === rival.id && prop.level > 0);
    if (building) return { type: "USE_ITEM", playerId: pid, itemId: "demon_edict", targetPlayerId: rival.id, edictMode: "demolish" };
  }
  if (player.items.includes("teleport")) {
    const dest = state.properties.find((prop) => prop.owner === null);
    if (dest && player.cash >= buyCost(player, nodeById(dest.nodeId).basePrice ?? 0) + 120) {
      return { type: "USE_ITEM", playerId: pid, itemId: "teleport", targetNodeId: dest.nodeId };
    }
  }
  if (player.items.includes("roadblock")) {
    return { type: "USE_ITEM", playerId: pid, itemId: "roadblock" };
  }
  void upgradeCost;
  return null;
}

// 郭靖 never aims attack items at 黄蓉
function canAttack(player: PlayerState, rival: PlayerState): boolean {
  return !(player.heroId === "guojing" && rival.heroId === "huangrong");
}

// Richest living rival by net worth
function richestThreat(state: GameState, player: PlayerState): PlayerState | null {
  let best: PlayerState | null = null;
  for (const other of state.players) {
    if (!other.alive || other.id === player.id) continue;
    if (!best || netWorth(state, other) > netWorth(state, best)) best = other;
  }
  return best;
}
