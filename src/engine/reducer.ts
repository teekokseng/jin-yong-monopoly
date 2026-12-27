import { ITEM_IDS } from "../data/items.ts";
import { tileDef, UPGRADE_RATE } from "../data/mapV1.ts";
import { chooseAiCommand } from "./ai.ts";
import {
  applyBankAction,
  chargeMandatory,
  resolveBlackShop,
  resolveShrineChoice,
  resolveVillain,
  rollShrine,
  tickIronShirts,
} from "./bankAndEvents.ts";
import { applyTurnStart, buyCost, computeToll, netWorth, upgradeCost } from "./characters.ts";
import { applyCheat } from "./cheats.ts";
import { blockToll, buyShopItem, useItem } from "./combatItems.ts";
import { cloneState, emit, silver } from "./events.ts";
import { aiLingboPulses, resolveLingbo, resolveLuding } from "./minigames.ts";
import { finishMove, rollForPlayer, walkPlayer } from "./movement.ts";
import { nextInt, pickOne, shuffle } from "./rng.ts";
import type { CommandResult, GameCommand, GameEvent, GameState, PlayerState } from "./types.ts";

// True after a winner has been crowned
function matchOver(state: GameState): boolean {
  return state.phase === "GAME_OVER";
}

// Apply one command to a cloned state and return the new state plus events
export function applyCommand(input: GameState, cmd: GameCommand): CommandResult {
  const state = cloneState(input);
  const events: GameEvent[] = [];
  if (state.phase === "GAME_OVER" && cmd.type !== "SUBMIT_CHEAT") {
    emit(state, events, "reject", "对局已经结束。");
    return { state, events };
  }

  const err = dispatch(state, cmd, events);
  if (err) emit(state, events, "reject", err);
  if (state.phase !== "GAME_OVER") settleBankruptcy(state, events);
  return { state, events };
}

// Route a command to its handler
function dispatch(state: GameState, cmd: GameCommand, events: GameEvent[]): string | null {
  if (cmd.type === "SUBMIT_CHEAT") {
    const pid = cmd.playerId ?? state.currentPlayer;
    return applyCheat(state, cmd.code, pid, events);
  }

  const actor = "playerId" in cmd ? state.players[cmd.playerId] : undefined;
  if (!actor || !actor.alive) return "这位侠客无法行动。";
  if (actor.id !== state.currentPlayer) return "还没轮到这位侠客。";

  switch (cmd.type) {
    case "USE_ITEM":
      if (state.phase !== "PRE_ROLL" && state.phase !== "AWAITING_ROLL") return "现在不能使用道具。";
      return useItem(state, cmd, events);
    case "USE_HERO_SKILL":
      return useHeroSkill(state, actor!, events);
    case "ROLL_DICE":
      return rollDice(state, actor!, events);
    case "BUY_PROPERTY":
      return buyProperty(state, actor!, cmd.accept, events);
    case "UPGRADE_PROPERTY":
      return upgradeProperty(state, actor!, cmd.accept, events);
    case "BANK_ACTION":
      return bankAction(state, actor!, cmd.action, cmd.amount, events);
    case "SHOP_BUY":
      return shopBuy(state, actor!, cmd.itemId, events);
    case "STATION_ACTION":
      return stationAction(state, actor!, cmd.action, cmd.tile, events);
    case "SHRINE_CHOICE":
      return shrineChoice(state, actor!, cmd.choice, events);
    case "MINIGAME_COMPLETE":
      return minigameComplete(state, actor!, cmd, events);
    case "END_TURN":
      return endTurn(state, actor!, events);
    default:
      return "未知指令。";
  }
}

// 杨过 may arm double dice once every three personal turns
function useHeroSkill(state: GameState, player: PlayerState, events: GameEvent[]): string | null {
  if (state.phase !== "PRE_ROLL" && state.phase !== "AWAITING_ROLL") return "现在不能发动绝技。";
  if (player.heroId !== "yangguo") return "这位侠客没有主动绝技。";
  if (player.turnsTaken % 3 !== 0) return "神雕轻功尚未准备好。";
  if (player.doubleDiceArmed) return "双骰已经备好。";
  player.doubleDiceArmed = true;
  emit(state, events, "hero_skill", "杨过发动神雕轻功，本回合改掷双骰。", { playerId: player.id });
  return null;
}

// Roll, walk, and resolve the landing tile
function rollDice(state: GameState, player: PlayerState, events: GameEvent[]): string | null {
  if (state.phase !== "PRE_ROLL" && state.phase !== "AWAITING_ROLL") return "现在不能掷骰。";
  state.phase = "RESOLVING_LAND";
  const outcome = rollForPlayer(state, player, events);
  walkPlayer(state, player, outcome.steps, events);
  finishMove(state, player, outcome.total, events);
  if (!player.alive) {
    beginNextTurn(state, events);
    return null;
  }
  resolveLanding(state, player, events);
  return null;
}

// Resolve whatever tile the player is standing on
function resolveLanding(state: GameState, player: PlayerState, events: GameEvent[]): void {
  const def = tileDef(player.position);
  const tile = state.tiles[player.position]!;
  emit(state, events, "land", player.name + " 停在 " + def.name + "。", { playerId: player.id, tile: player.position });

  if (def.kind === "property") {
    if (tile.owner === null) {
      const price = buyCost(player, def.price ?? 0);
      state.pending = { kind: "buy", tile: player.position, price };
      state.phase = "AWAITING_CHOICE";
      return;
    }
    if (tile.owner === player.id) {
      if (tile.level < 4) {
        const cost = upgradeCost(player, def.price ?? 0, UPGRADE_RATE[tile.level] ?? 0.5);
        state.pending = { kind: "upgrade", tile: player.position, cost, nextLevel: tile.level + 1 };
        state.phase = "AWAITING_CHOICE";
        return;
      }
      finishChoice(state, events);
      return;
    }
    const owner = state.players[tile.owner]!;
    if (owner.alive && !blockToll(player, events, state)) {
      const toll = computeToll(state, player, player.position);
      emit(state, events, "pay_toll", player.name + " 向 " + owner.name + " 支付过路费 " + toll + " 两。", {
        playerId: player.id,
        amount: -toll,
        tile: player.position,
      });
      chargeMandatory(state, player, toll, events, owner);
    }
    finishChoice(state, events);
    return;
  }

  if (def.kind === "shop") {
    const offers = shuffle(state, ITEM_IDS).slice(0, 3);
    state.pending = { kind: "shop", offers };
    state.phase = "AWAITING_CHOICE";
    emit(state, events, "shop_open", "藏宝阁摆出三件奇物。", { playerId: player.id, tile: player.position });
    return;
  }
  if (def.kind === "station") {
    state.pending = { kind: "station" };
    state.phase = "AWAITING_CHOICE";
    return;
  }
  if (def.kind === "bank") {
    state.pending = { kind: "bank" };
    state.phase = "AWAITING_CHOICE";
    emit(state, events, "bank_open", player.name + " 走进大宋钱庄。", { playerId: player.id, tile: 21 });
    return;
  }
  if (def.kind === "shrine" || def.kind === "huashan") {
    const shrineId = rollShrine(state, player.position);
    state.pending = { kind: "shrine", shrineId, tile: player.position };
    state.phase = "AWAITING_CHOICE";
    emit(state, events, "shrine_open", player.name + " 遇上奇遇。", { playerId: player.id, tile: player.position });
    return;
  }
  if (def.kind === "minigame") {
    const game = player.position === 24 ? "luding" : "lingbo";
    state.pending = { kind: "minigame", game, tile: player.position };
    state.phase = "AWAITING_CHOICE";
    emit(state, events, "minigame_open", player.name + " 踏入小游戏。", { playerId: player.id, tile: player.position });
    return;
  }
  if (def.kind === "villain") {
    resolveVillain(state, player, events);
    finishChoice(state, events);
    return;
  }
  if (def.kind === "blackshop") {
    resolveBlackShop(state, player, events);
    finishChoice(state, events);
    return;
  }
  finishChoice(state, events);
}

// Buy or decline the unowned tile underfoot
function buyProperty(state: GameState, player: PlayerState, accept: boolean, events: GameEvent[]): string | null {
  if (state.phase !== "AWAITING_CHOICE" || state.pending?.kind !== "buy") return "现在不能买地。";
  const pending = state.pending;
  if (accept) {
    if (player.cash < pending.price) return "现金不足，买不起这块地。";
    const tile = state.tiles[pending.tile]!;
    player.cash -= pending.price;
    tile.owner = player.id;
    tile.level = 0;
    tile.invested = pending.price;
    player.tilesBought += 1;
    player.expression = "happy";
    emit(state, events, "buy_land", player.name + " 买下 " + tileDef(pending.tile).name + "，花费 " + pending.price + " 两。", {
      playerId: player.id,
      tile: pending.tile,
      amount: -pending.price,
    });
  } else {
    emit(state, events, "buy_skip", player.name + " 没有买下 " + tileDef(pending.tile).name + "。", { playerId: player.id, tile: pending.tile });
  }
  finishChoice(state, events);
  return null;
}

// Upgrade or decline the owned tile underfoot
function upgradeProperty(state: GameState, player: PlayerState, accept: boolean, events: GameEvent[]): string | null {
  if (state.phase !== "AWAITING_CHOICE" || state.pending?.kind !== "upgrade") return "现在不能升级。";
  const pending = state.pending;
  if (accept) {
    if (player.cash < pending.cost) return "现金不足，无法升级。";
    const tile = state.tiles[pending.tile]!;
    player.cash -= pending.cost;
    tile.level = pending.nextLevel;
    tile.invested += pending.cost;
    player.expression = "happy";
    emit(state, events, "upgrade_build", player.name + " 将 " + tileDef(pending.tile).name + " 升到 " + pending.nextLevel + " 级。", {
      playerId: player.id,
      tile: pending.tile,
      amount: -pending.cost,
    });
  }
  finishChoice(state, events);
  return null;
}

// Handle 钱庄 actions; "done" closes the counter
function bankAction(
  state: GameState,
  player: PlayerState,
  action: "deposit" | "withdraw" | "half" | "all_in" | "all_out" | "done",
  amount: number | undefined,
  events: GameEvent[],
): string | null {
  if (state.phase !== "AWAITING_CHOICE" || state.pending?.kind !== "bank") return "现在不能进出钱庄。";
  const err = applyBankAction(state, player, action, amount, events);
  if (err) return err;
  if (action === "done") finishChoice(state, events);
  return null;
}

// Buy one shop offer or leave empty-handed
function shopBuy(state: GameState, player: PlayerState, itemId: PlayerState["items"][number] | null, events: GameEvent[]): string | null {
  if (state.phase !== "AWAITING_CHOICE" || state.pending?.kind !== "shop") return "现在不能逛藏宝阁。";
  if (itemId) {
    if (!state.pending.offers.includes(itemId)) return "柜上没有这件奇物。";
    const price = player.heroId === "huangrong" ? silver(itemByPrice(itemId) * 0.75) : itemByPrice(itemId);
    const err = buyShopItem(player, itemId, price);
    if (err) return err;
    emit(state, events, "shop_buy", player.name + " 买下奇物，花费 " + price + " 两。", { playerId: player.id, itemId, amount: -price });
  }
  finishChoice(state, events);
  return null;
}

// Look up the list price of an item
function itemByPrice(itemId: PlayerState["items"][number]): number {
  const prices: Record<string, number> = {
    control_dice: 800,
    qinggong_shoes: 700,
    turtle_breath: 600,
    acupoint: 900,
    soft_armor: 800,
    star_absorb: 1200,
    heaven_shift: 1400,
    five_poison: 900,
    equalize_wealth: 1600,
    dragon_palm: 1500,
    disguise_buy: 1800,
    jade_honey: 600,
    dog_beating: 1000,
    iron_shirt: 900,
    alliance_token: 2000,
  };
  return prices[itemId] ?? 0;
}

// Warp from the station or rest for 300 silver
function stationAction(
  state: GameState,
  player: PlayerState,
  action: "warp" | "rest",
  tile: number | undefined,
  events: GameEvent[],
): string | null {
  if (state.phase !== "AWAITING_CHOICE" || state.pending?.kind !== "station") return "现在不能使用驿站。";
  if (action === "rest") {
    player.cash += 300;
    emit(state, events, "station_rest", player.name + " 在驿站歇脚，获得 300 两。", { playerId: player.id, amount: 300 });
    finishChoice(state, events);
    return null;
  }
  if (tile === undefined || tile < 0 || tile > 27) return "请选择要去的格子。";
  const dest = state.tiles[tile]!;
  if (dest.owner !== null && dest.owner !== player.id) return "不能驿传到对手的地上。";
  if (player.cash < 500) return "现金不足 500 两。";
  player.cash -= 500;
  player.position = tile;
  emit(state, events, "station_warp", player.name + " 驿传到 " + tileDef(tile).name + "。", { playerId: player.id, tile, amount: -500 });
  state.pending = null;
  resolveLanding(state, player, events);
  return null;
}

// Resolve a 奇遇 choice
function shrineChoice(state: GameState, player: PlayerState, choice: 0 | 1 | 2, events: GameEvent[]): string | null {
  if (state.phase !== "AWAITING_CHOICE" || state.pending?.kind !== "shrine") return "现在没有奇遇可选。";
  const err = resolveShrineChoice(state, player, state.pending.shrineId, choice, events);
  if (err) return err;
  finishChoice(state, events);
  return null;
}

// Finish a mini-game from player input, or auto-play for a missing payload
function minigameComplete(
  state: GameState,
  player: PlayerState,
  cmd: Extract<GameCommand, { type: "MINIGAME_COMPLETE" }>,
  events: GameEvent[],
): string | null {
  if (state.phase !== "AWAITING_CHOICE" || state.pending?.kind !== "minigame") return "现在没有小游戏。";
  if (state.pending.game === "lingbo") {
    const pulses = cmd.pulses && cmd.pulses.length > 0 ? cmd.pulses : aiLingboPulses(state);
    resolveLingbo(state, player, pulses, events);
  } else {
    const stake = cmd.stake ?? (player.cash >= 500 ? 500 : 0);
    const bet = cmd.bet ?? "big";
    const result = resolveLuding(state, player, stake, bet, events);
    if (typeof result === "string") return result;
  }
  finishChoice(state, events);
  return null;
}

// Decline an optional choice, or reject a mandatory one
function endTurn(state: GameState, player: PlayerState, events: GameEvent[]): string | null {
  if (state.phase === "PRE_ROLL" || state.phase === "AWAITING_ROLL") return "请先掷骰。";
  if (state.phase === "AWAITING_CHOICE" && state.pending) {
    if (state.pending.kind === "buy") return buyProperty(state, player, false, events);
    if (state.pending.kind === "upgrade") return upgradeProperty(state, player, false, events);
    if (state.pending.kind === "shop") return shopBuy(state, player, null, events);
    if (state.pending.kind === "bank") return bankAction(state, player, "done", undefined, events);
    if (state.pending.kind === "station") return stationAction(state, player, "rest", undefined, events);
    return "这件事还没做完。";
  }
  if (state.phase === "CHECK_BANKRUPTCY" || state.phase === "RESOLVING_LAND") {
    beginNextTurn(state, events);
    return null;
  }
  return "现在不能结束回合。";
}

// Clear the pending choice and hand the turn onward
function finishChoice(state: GameState, events: GameEvent[]): void {
  state.pending = null;
  state.phase = "CHECK_BANKRUPTCY";
  settleBankruptcy(state, events);
  if (!matchOver(state)) beginNextTurn(state, events);
}

// Liquidate anyone who cannot cover a negative cash balance
function settleBankruptcy(state: GameState, events: GameEvent[]): void {
  for (const player of state.players) {
    if (!player.alive) continue;
    if (player.cash >= 0) continue;
    chargeMandatory(state, player, 0, events, null);
    if (player.cash < 0) {
      player.cash = 0;
    }
    if (player.cash < 0 || (!player.alive)) continue;
    if (player.cash + player.bank < 0) {
      chargeMandatory(state, player, 1, events, null);
    }
  }
  // Heroes whose cash went negative during start-of-turn fees must settle now
  for (const player of state.players) {
    if (!player.alive || player.cash >= 0) continue;
    const owed = -player.cash;
    player.cash = 0;
    chargeMandatory(state, player, owed, events, null);
  }
}

// Advance to the next living player, skipping stunned or closed-door turns
export function beginNextTurn(state: GameState, events: GameEvent[]): void {
  if (state.phase === "GAME_OVER") return;
  const alive = state.players.filter((p) => p.alive);
  if (alive.length <= 1) {
    state.phase = "GAME_OVER";
    state.winnerIds = alive.map((p) => p.id);
    state.pending = null;
    emit(state, events, "game_over", (alive[0]?.name ?? "无人") + " 笑到最后。", { playerId: alive[0]?.id });
    return;
  }

  if (state.mode === "quick" && state.maxRounds !== null && state.round > state.maxRounds) {
    crownByWealth(state, events);
    return;
  }

  let guard = 0;
  while (guard++ < 16) {
    let next = (state.currentPlayer + 1) % state.players.length;
    if (next === 0) {
      state.round += 1;
      if (state.mode === "quick" && state.maxRounds !== null && state.round > state.maxRounds) {
        crownByWealth(state, events);
        return;
      }
    }
    // Find the next living seat, wrapping the table
    let hops = 0;
    while (!state.players[next]!.alive && hops++ < state.players.length) {
      next = (next + 1) % state.players.length;
      if (next === 0) {
        state.round += 1;
        if (state.mode === "quick" && state.maxRounds !== null && state.round > state.maxRounds) {
          crownByWealth(state, events);
          return;
        }
      }
    }
    state.currentPlayer = next;
    state.turnSerial += 1;
    state.pending = null;
    const player = state.players[next]!;
    tickIronShirts(state, player.id);
    const skipped = applyTurnStart(state, player, events);
    settleBankruptcy(state, events);
    if (matchOver(state)) return;
    if (!player.alive) continue;
    if (skipped) continue;
    state.phase = "PRE_ROLL";
    emit(state, events, "turn", "第 " + state.round + " 回合，轮到 " + player.name + "。", { playerId: player.id });
    return;
  }
  state.phase = "PRE_ROLL";
}

// End a quick match by net worth
function crownByWealth(state: GameState, events: GameEvent[]): void {
  const alive = state.players.filter((p) => p.alive);
  let best = -Infinity;
  const winners: number[] = [];
  for (const p of alive) {
    const worth = netWorth(state, p);
    if (worth > best) {
      best = worth;
      winners.length = 0;
      winners.push(p.id);
    } else if (worth === best) winners.push(p.id);
  }
  state.phase = "GAME_OVER";
  state.winnerIds = winners;
  state.pending = null;
  const names = winners.map((id) => state.players[id]!.name).join("、");
  emit(state, events, "game_over", "三十回合期满，" + names + " 以身家 " + best + " 两胜出。", { amount: best });
}

// Open the first turn of a freshly created match
export function startMatch(input: GameState): CommandResult {
  const state = cloneState(input);
  const events: GameEvent[] = [];
  state.round = 1;
  state.currentPlayer = 0;
  state.pending = null;
  let guard = 0;
  while (guard++ < 8) {
    const player = state.players[state.currentPlayer]!;
    if (!player.alive) {
      state.currentPlayer = (state.currentPlayer + 1) % state.players.length;
      continue;
    }
    tickIronShirts(state, player.id);
    const skipped = applyTurnStart(state, player, events);
    settleBankruptcy(state, events);
    if (state.phase === "GAME_OVER") return { state, events };
    if (!player.alive || skipped) {
      state.currentPlayer = (state.currentPlayer + 1) % state.players.length;
      continue;
    }
    state.phase = "PRE_ROLL";
    emit(state, events, "turn", "第 " + state.round + " 回合，轮到 " + player.name + "。", { playerId: player.id });
    return { state, events };
  }
  state.phase = "PRE_ROLL";
  return { state, events };
}

// Drive one AI seat until the turn passes or the match ends
export function playAiTurn(input: GameState, limit = 24): CommandResult {
  let state = input;
  const events: GameEvent[] = [];
  const seat = state.currentPlayer;
  let guard = 0;
  while (state.phase !== "GAME_OVER" && state.currentPlayer === seat && guard++ < limit) {
    const cmd = chooseAiCommand(state);
    const result = applyCommand(state, cmd);
    state = result.state;
    events.push(...result.events);
    if (result.events.some((e) => e.type === "reject")) break;
  }
  return { state, events };
}

// Keep a reference so tree-shaking does not drop helpers used by tests
void nextInt;
void pickOne;
