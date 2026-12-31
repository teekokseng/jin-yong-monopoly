import { heroById } from "../data/characters.ts";
import { ATTACK_ITEMS, ITEM_IDS, ITEMS, TOP_ITEMS, itemById } from "../data/items.ts";
import { activateBoard, boardIdFromSaved } from "../data/board.ts";
import { MAP_V2, UNLUCKY_FINES, heavenBounceNodeId, heavenExitNodeId, nodeById, startNodeId } from "../data/mapV2.ts";
import { chooseAiCommand } from "./ai.ts";
import {
  buyCost,
  chargePlayer,
  computeToll,
  creditPlayer,
  interestRate,
  isLastPlace,
  netWorth,
  propertyAt,
  scaledLoss,
  shopQuote,
  earlyValleyFine,
  upgradeCost,
} from "./characters.ts";
import { WEEKLY_INTEREST_CAP, dateLabel, dayKind, dayTitle, isCalendar, rentGrowth, restockCoins, weekdayLabel } from "./calendar.ts";
import { cheatAmount, normalizeCheat } from "./cheats.ts";
import { cloneState, emit, silver } from "./events.ts";
import { forwardNeighbors, hopDistance, knockbackNode, rivalsOnNode } from "./graph.ts";
import { pickMiniGame, resolveMiniGame, scaledPayout } from "./minigames.ts";
import { nextInt, pickOne, shuffle } from "./rng.ts";
import { isPowered, jackpotOf, machineFor, settleSpin, spinIsLegal, type SpinPay } from "./machines.ts";
import { DICE_MACHINES } from "../data/diceMachines.ts";
import { PARRY_SHARE, SHARP_TIP, parryOpens, throwAimed } from "./skill.ts";
import type {
  ChestKind,
  CommandResult,
  GameCommand,
  GameEvent,
  GameState,
  ItemId,
  PlayerState,
} from "./types.ts";

const GOOD_CHESTS: ChestKind[] = ["treasure", "upgrade_all", "three_items", "warp_heaven"];
const CURSE_CHESTS: ChestKind[] = ["equalize", "to_valley", "laowantong", "shuffle_all"];

// Current living actor
function actor(state: GameState): PlayerState {
  return state.players[state.currentPlayer]!;
}

// Reject a command without changing rules state beyond the event
function reject(state: GameState, events: GameEvent[], message: string): CommandResult {
  emit(state, events, "reject", message);
  return { state, events };
}

// True when the command belongs to the current seat
function ownsTurn(state: GameState, playerId: number | undefined): boolean {
  return playerId === undefined || playerId === state.currentPlayer;
}

// Item bag capacity for a hero
function bagCap(player: PlayerState): number {
  return heroById(player.heroId).itemSlots;
}

// Add an item when the bag has room
function giveItem(player: PlayerState, itemId: ItemId): boolean {
  if (player.items.length >= bagCap(player)) return false;
  player.items.push(itemId);
  return true;
}

// Remove one copy of an item from the bag
function takeItem(player: PlayerState, itemId: ItemId): boolean {
  const index = player.items.indexOf(itemId);
  if (index < 0) return false;
  player.items.splice(index, 1);
  return true;
}

// Dice span for the current zone and hero quirks
export function diceSpan(player: PlayerState): { min: number; max: number } {
  if (player.zone === "unlucky") return { min: 1, max: 3 };
  if (player.zone === "heaven") return { min: 1, max: 2 };
  if (player.heroId === "yangguo" && player.turnsTaken > 0 && player.turnsTaken % 4 === 0) return { min: 1, max: 3 };
  if (player.heroId === "dongfang") return { min: 1, max: 8 };
  return { min: 1, max: 6 };
}

// Hand out what a machine paid, feed the shared pot, and light the 内力 lamps
function paySpin(state: GameState, events: GameEvent[], player: PlayerState, paid: SpinPay): void {
  const { jackpot, power } = DICE_MACHINES;
  state.jackpot = paid.jackpot ? jackpot.afterWin : Math.min(jackpot.max, jackpotOf(state) + jackpot.perSpin);
  const gain = player.heroId === "dongfang" ? paid.charge * 2 : paid.charge;
  player.charge = isPowered(player) ? 0 : Math.min(power.full, (player.charge ?? 0) + gain);
  if (paid.silver > 0) {
    creditPlayer(player, paid.silver);
    const say = paid.jackpot ? "中了大奖，独得彩池" : paid.hit ? "出手神准，赏银" : "得机台赏银";
    emit(state, events, paid.jackpot ? "spin_jackpot" : "sharp_throw", player.name + say + paid.silver + "两。", { playerId: player.id, amount: paid.silver });
  } else if (paid.silver < 0) {
    chargePlayer(state, player, -paid.silver);
    emit(state, events, "spin_slip", player.name + "脚下一滑，掉了" + -paid.silver + "两。", { playerId: player.id, amount: paid.silver });
  }
}

// Warp a player into 恶人谷 and clear remaining steps
function warpValley(state: GameState, events: GameEvent[], player: PlayerState): void {
  if (player.heroId === "zhangwuji") {
    emit(state, events, "valley_resist", player.name + "九阳护体，未入恶人谷。", { playerId: player.id });
    return;
  }
  player.zone = "unlucky";
  player.nodeId = "E0";
  player.lastNodeId = null;
  player.unluckyTurns = 0;
  state.remainingSteps = 0;
  const fine = earlyValleyFine(state.round, player, UNLUCKY_FINES.E0 ?? 100);
  chargePlayer(state, player, fine);
  player.expression = "shocked";
  emit(state, events, "valley_enter", player.name + "跌入恶人谷，罚" + fine + "两。", { playerId: player.id, nodeId: "E0", amount: -fine });
  emit(state, events, "WARP_TRAP", player.name + "坠入恶人谷。", { playerId: player.id, nodeId: "E0", amount: -fine });
  emit(state, events, "SILVER_TRANSFER", player.name + "恶人谷罚银。", { playerId: player.id, amount: -fine });
}

// Send a last-place hero onto 侠客岛
function warpHeaven(state: GameState, events: GameEvent[], player: PlayerState): void {
  player.zone = "heaven";
  player.nodeId = "H0";
  player.lastNodeId = null;
  state.remainingSteps = 0;
  creditPlayer(player, 600);
  player.expression = "happy";
  emit(state, events, "heaven_enter", player.name + "踏入侠客岛，腊八粥宴得六百两。", { playerId: player.id, nodeId: "H0", amount: 600 });
  emit(state, events, "WARP_HEAVEN", player.name + "飞升侠客岛。", { playerId: player.id, nodeId: "H0", amount: 600 });
  emit(state, events, "SILVER_TRANSFER", player.name + "侠客岛得银。", { playerId: player.id, amount: 600 });
}

// Return a hero from a side zone onto the main town
function warpMain(player: PlayerState, nodeId: string): void {
  player.zone = "main";
  player.nodeId = nodeId;
  player.lastNodeId = null;
  player.unluckyTurns = 0;
}

// Apply heaven tile joy when entering H1-H3
function applyHeavenTile(state: GameState, events: GameEvent[], player: PlayerState): void {
  if (player.nodeId === "H1") {
    for (let i = 0; i < 2; i++) giveItem(player, pickOne(state, TOP_ITEMS));
    emit(state, events, "heaven_reward", player.name + "在太玄经石壁得两件秘籍。", { playerId: player.id, nodeId: "H1" });
  } else if (player.nodeId === "H2") {
    creditPlayer(player, 900);
    emit(state, events, "heaven_reward", player.name + "打开侠客宝库，得九百两。", { playerId: player.id, nodeId: "H2", amount: 900 });
  } else if (player.nodeId === "H3") {
    const owned = state.properties.filter((prop) => prop.owner === player.id && prop.level < 4);
    if (owned.length > 0) {
      const prop = pickOne(state, owned);
      prop.level += 1;
      prop.invested += upgradeCost(player, nodeById(prop.nodeId).basePrice ?? 0, prop.level);
      emit(state, events, "heaven_reward", player.name + "获仙鹤免费升级" + nodeById(prop.nodeId).name + "。", { playerId: player.id });
    }
    const exitId = heavenExitNodeId();
    warpMain(player, exitId);
    emit(state, events, "heaven_exit", player.name + "仙鹤送归中央广场。", { playerId: player.id, nodeId: exitId });
  }
}

// Equalize pocket cash across living heroes
function equalizeCash(state: GameState, events: GameEvent[]): void {
  const living = state.players.filter((player) => player.alive);
  const total = living.reduce((sum, player) => sum + player.cash, 0);
  const share = silver(total / living.length);
  for (const player of living) player.cash = share;
  emit(state, events, "equalize", "现银均分为" + share + "两。", { amount: share });
}

// Open a shuffled 3-chest gamble. A road find hides one good chest; the Sunday gift hides two.
function openChest(state: GameState, events: GameEvent[], goodCount: 1 | 2 = 1): void {
  const good = goodCount === 1 ? [pickOne(state, GOOD_CHESTS)] : shuffle(state, GOOD_CHESTS).slice(0, goodCount);
  const curses = shuffle(state, CURSE_CHESTS).slice(0, 3 - goodCount);
  const chests = shuffle(state, [...good, ...curses]);
  state.phase = "AWAITING_CHEST";
  state.pending = { kind: "chest", chests };
  state.chestOpenedThisStep = true;
  state.pendingStepInterrupt = "chest";
  emit(state, events, "chest_open", "仙人圈三宝箱落下，请选一口。", { playerId: state.currentPlayer });
  emit(state, events, "CHEST_OPEN", "仙人圈三宝箱落下。", { playerId: state.currentPlayer });
}

// Apply one chest outcome
function applyChest(state: GameState, events: GameEvent[], kind: ChestKind): void {
  const player = actor(state);
  if (kind === "treasure") {
    creditPlayer(player, 800);
    emit(state, events, "chest_good", player.name + "开出八百两宝藏。", { playerId: player.id, amount: 800 });
  } else if (kind === "upgrade_all") {
    for (const prop of state.properties) {
      if (prop.owner === player.id && prop.level < 4) prop.level += 1;
    }
    emit(state, events, "chest_good", player.name + "所有地产免费升一级。", { playerId: player.id });
  } else if (kind === "three_items") {
    for (let i = 0; i < 3; i++) giveItem(player, pickOne(state, TOP_ITEMS));
    emit(state, events, "chest_good", player.name + "得三件高级秘籍。", { playerId: player.id });
  } else if (kind === "warp_heaven") {
    warpHeaven(state, events, player);
  } else if (kind === "equalize") {
    equalizeCash(state, events);
  } else if (kind === "to_valley") {
    warpValley(state, events, player);
  } else if (kind === "laowantong") {
    if (player.items.length > 0) player.items.splice(nextInt(state, 0, player.items.length - 1), 1);
    chargePlayer(state, player, scaledLoss(player, 300));
    emit(state, events, "chest_curse", "老顽童偷走秘籍并扣三百两。", { playerId: player.id, amount: -300 });
  } else if (kind === "shuffle_all") {
    const living = state.players.filter((entry) => entry.alive);
    const spots = shuffle(
      state,
      living.map((entry) => ({ nodeId: entry.nodeId, zone: entry.zone })),
    );
    living.forEach((entry, index) => {
      entry.nodeId = spots[index]!.nodeId;
      entry.zone = spots[index]!.zone;
      entry.lastNodeId = null;
    });
    emit(state, events, "chest_curse", "全员随机大换位！", { playerId: player.id });
  }
}

// Collect road items and pouches on the current node
function collectRoadLoot(state: GameState, events: GameEvent[], player: PlayerState): void {
  const coinIndex = state.coins.indexOf(player.nodeId);
  if (coinIndex >= 0) {
    state.coins.splice(coinIndex, 1);
    player.coins += 1;
    emit(state, events, "coin_pick", player.name + "拾得一枚铜钱。", { playerId: player.id, nodeId: player.nodeId });
  }
  const pouchIndex = state.pouches.findIndex((pouch) => pouch.nodeId === player.nodeId);
  if (pouchIndex >= 0) {
    const pouch = state.pouches[pouchIndex]!;
    creditPlayer(player, pouch.amount);
    state.pouches.splice(pouchIndex, 1);
    emit(state, events, "collect_gold", player.name + "拾起" + pouch.amount + "两银袋。", { playerId: player.id, amount: pouch.amount, nodeId: player.nodeId });
  }
  const itemIndex = state.roadItems.findIndex((item) => item.nodeId === player.nodeId);
  if (itemIndex >= 0) {
    const drop = state.roadItems[itemIndex]!;
    const copies = player.cloneTurns > 0 ? 2 : 1;
    let taken = 0;
    for (let i = 0; i < copies; i++) {
      if (giveItem(player, drop.itemId)) taken += 1;
    }
    if (taken > 0) {
      state.roadItems.splice(itemIndex, 1);
      emit(state, events, "road_item", player.name + "拾得" + itemById(drop.itemId).name + (taken > 1 ? "×2" : "") + "。", {
        playerId: player.id,
        itemId: drop.itemId,
        nodeId: player.nodeId,
      });
    }
  }
}

// Rival bump quirks, bomb pass, and yangguo/zhangwuji silver
function resolveBump(state: GameState, events: GameEvent[], player: PlayerState): void {
  for (const rival of rivalsOnNode(state, player)) {
    if (player.bombTurns > 0 && rival.bombTurns === 0) {
      rival.bombTurns = player.bombTurns;
      player.bombTurns = 0;
      emit(state, events, "bomb_pass", player.name + "把雷火弹传给" + rival.name + "。", { playerId: player.id });
    } else if (rival.bombTurns > 0 && player.bombTurns === 0) {
      player.bombTurns = rival.bombTurns;
      rival.bombTurns = 0;
      emit(state, events, "bomb_pass", rival.name + "把雷火弹传给" + player.name + "。", { playerId: player.id });
    }
    if (player.heroId === "yangguo") {
      const stolen = Math.min(60, rival.cash + rival.bank);
      const fromCash = Math.min(rival.cash, stolen);
      rival.cash -= fromCash;
      rival.bank -= stolen - fromCash;
      creditPlayer(player, stolen);
      emit(state, events, "steal", player.name + "神雕掠阵，顺走" + stolen + "两。", { playerId: player.id, amount: stolen });
      emit(state, events, "SKILL_CUTIN", "神雕掠阵！", { playerId: player.id, amount: stolen });
      emit(state, events, "SILVER_TRANSFER", player.name + "掠阵得银。", { playerId: player.id, amount: stolen });
    }
    if (player.heroId === "zhangwuji") {
      const gift = Math.min(80, player.cash);
      player.cash -= gift;
      creditPlayer(rival, gift);
      emit(state, events, "gift", player.name + "心软，赠" + rival.name + gift + "两。", { playerId: player.id, amount: -gift });
    }
  }
}

// Three shop offers, with a debug-forced item kept on the counter
function shopOffers(state: GameState): ItemId[] {
  const offers = shuffle(state, ITEM_IDS).slice(0, 3);
  const forced = state.forcedShopItem;
  if (forced && !offers.includes(forced)) offers[0] = forced;
  return offers;
}

// Resolve a STOCK token as an item id or a Chinese item name
function itemFromStock(token: string): ItemId | null {
  const trimmed = token.trim();
  const lower = trimmed.toLowerCase();
  const byId = ITEM_IDS.find((id) => id === lower);
  if (byId) return byId;
  const byName = ITEMS.find((item) => item.name === trimmed);
  return byName?.id ?? null;
}

// Open the bank sheet for a debug cheat
function openBankSheet(state: GameState, events: GameEvent[]): void {
  state.phase = "AWAITING_PASS_BANK";
  state.pending = { kind: "bank" };
  state.pendingStepInterrupt = "bank";
  emit(state, events, "pass_bank", actor(state).name + "打开钱庄。", { playerId: state.currentPlayer });
}

// Open the shop sheet for a debug cheat
function openShopSheet(state: GameState, events: GameEvent[]): void {
  const offers = shopOffers(state);
  state.phase = "AWAITING_PASS_SHOP";
  state.pending = { kind: "shop", offers, bought: false, sold: false };
  state.pendingStepInterrupt = "shop";
  emit(state, events, "pass_shop", actor(state).name + "打开百宝阁。", { playerId: state.currentPlayer });
}

// Open a 武林地契 on the current lot, or the first unowned property
function openDeedSheet(state: GameState, events: GameEvent[]): boolean {
  const player = actor(state);
  const here = propertyAt(state, player.nodeId);
  const target = here && here.owner === null
    ? here
    : state.properties.find((prop) => prop.owner === null) ?? null;
  if (!target) return false;
  if (player.nodeId !== target.nodeId) {
    player.lastNodeId = player.nodeId;
    player.nodeId = target.nodeId;
    player.zone = "main";
  }
  const node = nodeById(target.nodeId);
  const price = buyCost(player, node.basePrice ?? 0);
  state.phase = "AWAITING_LAND_CHOICE";
  state.pending = { kind: "buy", nodeId: target.nodeId, price };
  emit(state, events, "land_offer", node.name + "待售，价" + price + "两。", { playerId: player.id, nodeId: node.id, amount: price });
  return true;
}

// Pause for bank or shop when the mover is a human; AI still pauses so playAiTurn can answer
function maybePassService(state: GameState, events: GameEvent[], player: PlayerState): boolean {
  const node = nodeById(player.nodeId);
  if (player.zone !== "main") return false;
  if (node.type === "bank") {
    state.phase = "AWAITING_PASS_BANK";
    state.pending = { kind: "bank" };
    state.pendingStepInterrupt = "bank";
    emit(state, events, "pass_bank", player.name + "路过" + node.name + "。", { playerId: player.id, nodeId: node.id });
    return true;
  }
  if (node.type === "shop") {
    const offers = shopOffers(state);
    state.phase = "AWAITING_PASS_SHOP";
    state.pending = { kind: "shop", offers, bought: false, sold: false };
    state.pendingStepInterrupt = "shop";
    emit(state, events, "pass_shop", player.name + "路过" + node.name + "。", { playerId: player.id, nodeId: node.id });
    return true;
  }
  return false;
}

// Step onto the next node and apply pass-by effects
function stepOnto(state: GameState, events: GameEvent[], nextId: string): void {
  const player = actor(state);
  player.lastNodeId = player.nodeId;
  player.nodeId = nextId;
  state.remainingSteps = Math.max(0, state.remainingSteps - 1);
  state.chestOpenedThisStep = false;
  emit(state, events, "step_hop", player.name + "走到" + nodeById(nextId).name + "。", { playerId: player.id, nodeId: nextId });
  emit(state, events, "TILE_HOP", player.name + "跃向" + nodeById(nextId).name + "。", { playerId: player.id, nodeId: nextId });

  if (player.zone === "unlucky") {
    const fine = earlyValleyFine(state.round, player, UNLUCKY_FINES[nextId] ?? 0);
    if (fine > 0) {
      chargePlayer(state, player, fine);
      emit(state, events, "valley_fine", player.name + "在恶人谷被罚" + fine + "两。", { playerId: player.id, amount: -fine, nodeId: nextId });
    }
    if (nextId === "E5") {
      const startId = startNodeId();
      warpMain(player, startId);
      state.remainingSteps = 0;
      emit(state, events, "valley_exit", player.name + "逃出恶人谷，回到襄阳城门。", { playerId: player.id, nodeId: startId });
    }
    return;
  }

  if (player.zone === "heaven") {
    applyHeavenTile(state, events, player);
    return;
  }

  if (player.heroId === "linghuchong") {
    const drink = Math.min(3, player.cash);
    player.cash -= drink;
    if (drink > 0) emit(state, events, "wine", player.name + "边走边喝，花去" + drink + "两。", { playerId: player.id, amount: -drink });
  }
  if (nextId === startNodeId()) {
    creditPlayer(player, 300);
    emit(state, events, "pass_start", player.name + "经过襄阳城门，领三百两。", { playerId: player.id, amount: 300 });
  }
  resolveBump(state, events, player);
  if (state.roadblockNode === nextId && player.flyTurns <= 0 && state.roadblockOwner !== player.id) {
    state.remainingSteps = 0;
    player.lastNodeId = nextId;
    state.roadblockNode = null;
    state.roadblockOwner = null;
    emit(state, events, "roadblock", player.name + "撞上缩骨障，停步掉头。", { playerId: player.id, nodeId: nextId });
    emit(state, events, "ROADBLOCK_BONK", player.name + "撞上路障。", { playerId: player.id, nodeId: nextId });
  }
  collectRoadLoot(state, events, player);
  if (player.nodeId === state.saodisengNode && !state.chestOpenedThisStep) {
    openChest(state, events);
    return;
  }
  maybePassService(state, events, player);
}

// Continue walking until a fork, interrupt, or the steps run out
function continueMove(state: GameState, events: GameEvent[]): void {
  const player = actor(state);
  let guard = 0;
  while (state.remainingSteps > 0 && guard < 24) {
    guard += 1;
    if (state.phase !== "MOVING" && state.phase !== "PRE_ROLL") return;
    state.phase = "MOVING";
    const choices = forwardNeighbors(player);
    if (choices.length >= 2) {
      state.phase = "AWAITING_DIRECTION";
      state.pending = { kind: "direction", choices };
      state.pendingStepInterrupt = "direction";
      emit(state, events, "fork", player.name + "来到岔路，请选方向。", { playerId: player.id, nodeId: player.nodeId });
      emit(state, events, "FORK_WAIT", player.name + "在岔路口张望。", { playerId: player.id, nodeId: player.nodeId });
      return;
    }
    const next = choices[0];
    if (!next) break;
    stepOnto(state, events, next);
    if (state.phase !== "MOVING") return;
  }
  resolveLanding(state, events);
}

// Move one toll from the visitor to the owner
function payToll(state: GameState, events: GameEvent[], player: PlayerState, owner: PlayerState, nodeId: string, toll: number): void {
  chargePlayer(state, player, toll);
  creditPlayer(owner, toll);
  player.tollsPaid += toll;
  owner.tollsEarned += toll;
  emit(state, events, "pay_toll", player.name + "付给" + owner.name + toll + "两过路费。", { playerId: player.id, amount: -toll, nodeId });
  emit(state, events, "SILVER_TRANSFER", player.name + "支付过路费。", { playerId: player.id, amount: -toll, nodeId });
  if (toll >= 400) emit(state, events, "SKILL_CUTIN", player.name + "肉痛付租。", { playerId: player.id, amount: -toll });
}

// Resolve the tile after movement ends
function resolveLanding(state: GameState, events: GameEvent[]): void {
  const player = actor(state);
  state.pendingStepInterrupt = null;
  state.remainingSteps = 0;
  if (!player.alive) {
    finishTurn(state, events);
    return;
  }
  if (player.zone === "unlucky") {
    if (player.unluckyTurns >= 4 || player.nodeId === "E5") {
      const startId = startNodeId();
      warpMain(player, startId);
      emit(state, events, "valley_exit", player.name + "熬过恶人谷，回到襄阳城门。", { playerId: player.id, nodeId: startId });
    }
    finishTurn(state, events);
    return;
  }
  if (player.zone === "heaven") {
    finishTurn(state, events);
    return;
  }
  const node = nodeById(player.nodeId);
  if (node.type === "heaven_gate") {
    if (isLastPlace(state, player)) warpHeaven(state, events, player);
    else {
      const bounceId = heavenBounceNodeId(node.id, player.lastNodeId);
      player.lastNodeId = node.id;
      player.nodeId = bounceId;
      emit(state, events, "heaven_bounce", player.name + "不是末席，隐士碑将人送回华山坛。", { playerId: player.id, nodeId: bounceId });
    }
    finishTurn(state, events);
    return;
  }
  if (node.type === "trap" && player.flyTurns <= 0) {
    warpValley(state, events, player);
    finishTurn(state, events);
    return;
  }
  if (node.type === "shrine" && !state.chestOpenedThisStep) {
    if (nextInt(state, 0, 2) === 0 && giveItem(player, "shrink_bone")) {
      emit(state, events, "shrine_drop", player.name + "奇遇得缩骨功秘籍。", { playerId: player.id, itemId: "shrink_bone", nodeId: node.id });
    }
    openChest(state, events);
    return;
  }
  if (node.type === "minigame") {
    const gameId = pickMiniGame(state);
    state.phase = "AWAITING_MINIGAME";
    state.pending = { kind: "minigame", gameId, nodeId: node.id };
    emit(state, events, "minigame_start", "比武开始：" + gameId + "。", { playerId: player.id, nodeId: node.id });
    return;
  }
  if (node.type === "property") {
    const prop = propertyAt(state, node.id);
    if (!prop) {
      finishTurn(state, events);
      return;
    }
    if (prop.owner === null) {
      const price = buyCost(player, node.basePrice ?? 0);
      state.phase = "AWAITING_LAND_CHOICE";
      state.pending = { kind: "buy", nodeId: node.id, price };
      emit(state, events, "land_offer", node.name + "待售，价" + price + "两。", { playerId: player.id, nodeId: node.id, amount: price });
      return;
    }
    if (prop.owner === player.id) {
      if (prop.level >= 4) {
        finishTurn(state, events);
        return;
      }
      const maxLevels = player.cloneTurns > 0 && prop.level <= 2 ? 2 : 1;
      const cost = upgradeCost(player, node.basePrice ?? 0, prop.level + 1);
      state.phase = "AWAITING_LAND_CHOICE";
      state.pending = { kind: "upgrade", nodeId: node.id, cost, nextLevel: prop.level + 1, maxLevels };
      emit(state, events, "upgrade_offer", node.name + "可升级，价" + cost + "两。", { playerId: player.id, nodeId: node.id, amount: cost });
      return;
    }
    if (player.flyTurns > 0) {
      emit(state, events, "fly_pass", player.name + "梯云纵掠过，免交过路费。", { playerId: player.id, nodeId: node.id });
      finishTurn(state, events);
      return;
    }
    const owner = state.players[prop.owner]!;
    const toll = computeToll(state, player, prop);
    if (player.reverseTurns > 0) {
      chargePlayer(state, owner, toll);
      creditPlayer(player, toll);
      owner.tollsPaid += toll;
      player.tollsEarned += toll;
      emit(state, events, "reverse_rent", "斗转星移！" + owner.name + "反付" + player.name + toll + "两。", { playerId: player.id, amount: toll, nodeId: node.id });
    } else if (parryOpens(state, toll)) {
      state.phase = "AWAITING_PARRY";
      state.pending = { kind: "parry", nodeId: node.id, ownerId: owner.id, toll };
      emit(state, events, "parry_open", owner.name + "拦路收租" + toll + "两。", { playerId: player.id, nodeId: node.id });
      return;
    } else payToll(state, events, player, owner, node.id, toll);
    finishTurn(state, events);
    return;
  }
  if (node.type === "jail") {
    player.jailTurns = 1;
    player.expression = "dizzy";
    emit(state, events, "jail", player.name + "被关进大牢，下回合停步。", { playerId: player.id, nodeId: node.id });
    finishTurn(state, events);
    return;
  }
  if (node.type === "crossroads") {
    emit(state, events, "crossroads", player.name + "停在岔口，并无事件。", { playerId: player.id, nodeId: node.id });
    finishTurn(state, events);
    return;
  }
  if (node.type === "start" || node.type === "shop" || node.type === "bank" || node.type === "unlucky" || node.type === "heaven") {
    finishTurn(state, events);
    return;
  }
  finishTurn(state, events);
}

// Resume walking after a pass-by or chest interrupt
function resumeAfterInterrupt(state: GameState, events: GameEvent[]): void {
  const player = actor(state);
  state.pending = null;
  state.pendingStepInterrupt = null;
  if (player.zone === "main") {
    const node = nodeById(player.nodeId);
    if (node.type === "bank" && state.phase !== "AWAITING_PASS_BANK") {
      // already handled
    }
  }
  if (state.remainingSteps > 0) {
    state.phase = "MOVING";
    continueMove(state, events);
    return;
  }
  resolveLanding(state, events);
}

// After a chest, still honor a bank or shop on the same node
function resumeAfterChest(state: GameState, events: GameEvent[]): void {
  const player = actor(state);
  state.pending = null;
  if (player.zone === "main" && maybePassService(state, events, player)) return;
  resumeAfterInterrupt(state, events);
}

// Mark bankrupt heroes and crown a winner when the match ends
function settleBankruptcy(state: GameState, events: GameEvent[]): void {
  let wentBankrupt = false;
  for (const player of state.players) {
    if (!player.alive) continue;
    const owns = state.properties.some((prop) => prop.owner === player.id);
    if (player.cash <= 0 && player.bank <= 0 && !owns) {
      player.alive = false;
      wentBankrupt = true;
      emit(state, events, "bankrupt", player.name + "囊中羞涩，退出江湖。", { playerId: player.id });
    }
  }
  if (state.mode === "quick" && wentBankrupt) {
    crownByWorth(state, events, "bankrupt");
    return;
  }
  const rich = state.mode !== "bankruptcy" ? undefined : state.players.find((player) => player.alive && player.cash + player.bank >= 15000);
  if (rich) {
    state.phase = "GAME_OVER";
    state.winnerIds = [rich.id];
    state.endReason = "goal";
    state.pending = null;
    emit(state, events, "game_over", rich.name + "攒够一万五千两，一统江湖。");
    return;
  }
  const living = state.players.filter((player) => player.alive);
  if (living.length <= 1) {
    state.phase = "GAME_OVER";
    state.winnerIds = living.map((player) => player.id);
    state.endReason = "last";
    state.pending = null;
    emit(state, events, "game_over", (living[0]?.name ?? "无人") + "一统江湖。");
    return;
  }
  if (state.maxRounds && state.round > state.maxRounds) {
    crownByWorth(state, events);
    return;
  }
  if (state.mode === "bankruptcy" && state.round > 48) {
    crownByWorth(state, events);
  }
}

// Crown the richest living hero
function crownByWorth(state: GameState, events: GameEvent[], reason: "time" | "bankrupt" = "time"): void {
  const living = state.players.filter((player) => player.alive);
  state.endReason = reason;
  state.dayEvent = null;
  let best = living[0]!;
  for (const player of living) {
    if (netWorth(state, player) > netWorth(state, best)) best = player;
  }
  state.phase = "GAME_OVER";
  state.winnerIds = [best.id];
  state.pending = null;
  emit(state, events, "game_over", best.name + "以身家" + netWorth(state, best) + "两夺魁。");
}

// Spawn 2-3 road items on empty main tiles
function spawnRoadItems(state: GameState, events: GameEvent[]): void {
  const occupied = new Set(state.roadItems.map((item) => item.nodeId));
  const pool = MAP_V2.filter((node) => node.zone === "main" && !occupied.has(node.id)).map((node) => node.id);
  const count = nextInt(state, 2, 3);
  for (let i = 0; i < count && pool.length > 0; i++) {
    const index = nextInt(state, 0, pool.length - 1);
    const nodeId = pool.splice(index, 1)[0]!;
    const itemId = pickOne(state, ITEM_IDS);
    state.roadItems.push({ nodeId, itemId });
  }
  emit(state, events, "road_spawn", "江湖路上落下新的秘籍。");
}

// Walk 扫地僧 1-2 main nodes
function moveSaodiseng(state: GameState): void {
  const steps = nextInt(state, 1, 2);
  for (let i = 0; i < steps; i++) {
    const node = nodeById(state.saodisengNode);
    const next = pickOne(state, node.neighbors.filter((id) => nodeById(id).zone === "main"));
    if (next) state.saodisengNode = next;
  }
}

// Pay monthly bank interest and 郭靖's free finger snipe
function settleMonth(state: GameState, events: GameEvent[]): void {
  state.month += 1;
  for (const player of state.players) {
    if (!player.alive) continue;
    const earned = silver(player.bank * interestRate(player));
    const interest = isCalendar(state) ? Math.min(WEEKLY_INTEREST_CAP, earned) : earned;
    player.bank += interest;
    if (interest > 0) emit(state, events, "interest", player.name + "钱庄得息" + interest + "两。", { playerId: player.id, amount: interest });
    if (player.heroId === "guojing") {
      giveItem(player, "finger_snipe");
      emit(state, events, "month_perk", "郭靖本周得弹指神通。", { playerId: player.id, itemId: "finger_snipe" });
    }
  }
}

// Thursday: each hero's leading plot grows one level for free, so tall buildings appear in a normal match
function raiseFlagships(state: GameState, events: GameEvent[]): void {
  for (const player of state.players) {
    if (!player.alive) continue;
    const [lead] = state.properties
      .filter((prop) => prop.owner === player.id && prop.level < 4)
      .sort((a, b) => b.level - a.level || (nodeById(b.nodeId).basePrice ?? 0) - (nodeById(a.nodeId).basePrice ?? 0));
    if (!lead) continue;
    lead.level += 1;
    emit(state, events, "build_day", "动土吉日：" + player.name + "的" + nodeById(lead.nodeId).name + "免费升到" + lead.level + "级。", { playerId: player.id, nodeId: lead.nodeId });
  }
}

// Open a new day. Returns true when a weekend event must be answered before the first turn.
function startDay(state: GameState, events: GameEvent[]): boolean {
  const kind = dayKind(state.round);
  restockCoins(state);
  if (kind === "plain") return false;
  const rentNote = kind === "payday" && rentGrowth(state) > 1 ? " · 过路费涨至" + rentGrowth(state).toFixed(1) + "倍" : "";
  emit(state, events, "day_event", weekdayLabel(state.round) + " · " + dayTitle(state.round) + rentNote, { amount: state.round });
  if (kind === "payday") {
    settleMonth(state, events);
    return false;
  }
  if (kind === "scrolls") {
    spawnRoadItems(state, events);
    return false;
  }
  if (kind === "build") {
    raiseFlagships(state, events);
    return false;
  }
  const resumeSeat = state.currentPlayer;
  const living = state.players.filter((player) => player.alive);
  if (kind === "contest") {
    // A human plays the arcade game when one is still in; otherwise the AI seats are scored
    const host = living.find((player) => !player.isAI) ?? living[0]!;
    const gameId = pickMiniGame(state);
    state.dayEvent = { kind: "contest", resumeSeat };
    state.currentPlayer = host.id;
    state.phase = "AWAITING_MINIGAME";
    state.pending = { kind: "minigame", gameId, nodeId: host.nodeId };
    emit(state, events, "minigame_start", dateLabel(state.round) + "比武大会，群侠同台。", { playerId: host.id });
    return true;
  }
  // Heroes held in 恶人谷 or 侠客岛 are out of the sage's reach
  const reachable = living.filter((player) => player.zone === "main");
  if (reachable.length === 0) return false;
  const lucky = pickOne(state, reachable);
  state.dayEvent = { kind: "sage", resumeSeat };
  state.currentPlayer = lucky.id;
  emit(state, events, "sage_visit", "扫地僧来到" + lucky.name + "面前，赠宝箱三口。", { playerId: lucky.id });
  openChest(state, events, 2);
  return true;
}

// Hand the day back after a weekend event and open the first turn
function resumeDay(state: GameState, events: GameEvent[]): void {
  const resumeSeat = state.dayEvent?.resumeSeat ?? state.currentPlayer;
  state.dayEvent = null;
  state.pending = null;
  state.pendingStepInterrupt = null;
  state.remainingSteps = 0;
  settleBankruptcy(state, events);
  if (state.winnerIds.length > 0) return;
  for (let i = 0; i < state.players.length; i++) {
    const seat = (resumeSeat + i) % state.players.length;
    if (!state.players[seat]!.alive) continue;
    state.currentPlayer = seat;
    beginTurn(state, events);
    return;
  }
}

// Tick bombs and timed buffs at the end of a turn
function tickTimers(state: GameState, events: GameEvent[], player: PlayerState): void {
  if (player.bombTurns > 0) {
    player.bombTurns -= 1;
    if (player.bombTurns === 0) {
      const loss = scaledLoss(player, 600);
      chargePlayer(state, player, loss);
      emit(state, events, "bomb_boom", player.name + "身上雷火弹引爆，损失" + loss + "两。", { playerId: player.id, amount: -loss });
      warpValley(state, events, player);
    }
  }
  if (player.flyTurns > 0) player.flyTurns -= 1;
  if (player.cloneTurns > 0) player.cloneTurns -= 1;
  if (player.reverseTurns > 0) player.reverseTurns -= 1;
}

// Advance to the next living seat and open their turn
function finishTurn(state: GameState, events: GameEvent[]): void {
  if (state.phase === "GAME_OVER") return;
  const player = actor(state);
  tickTimers(state, events, player);
  settleBankruptcy(state, events);
  if (state.winnerIds.length > 0) return;
  state.pending = null;
  state.remainingSteps = 0;
  state.pendingStepInterrupt = null;
  const start = state.currentPlayer;
  for (let i = 1; i <= state.players.length; i++) {
    const next = (start + i) % state.players.length;
    if (!state.players[next]!.alive) continue;
    state.currentPlayer = next;
    if (next <= start) {
      state.round += 1;
      if (state.maxRounds && state.round > state.maxRounds) {
        crownByWorth(state, events);
        return;
      }
      moveSaodiseng(state);
      if (isCalendar(state)) {
        if (startDay(state, events)) return;
      } else {
        if (state.round % 3 === 0) spawnRoadItems(state, events);
        if ((state.round - 1) % 4 === 0 && state.round > 1) settleMonth(state, events);
      }
    }
    beginTurn(state, events);
    return;
  }
}

// Start-of-turn quirks, sleeps, and valley clocks
export function beginTurn(state: GameState, events: GameEvent[]): void {
  const player = actor(state);
  player.turnsTaken += 1;
  state.turnSerial += 1;
  state.chestOpenedThisStep = false;
  if (player.zone === "unlucky") {
    player.unluckyTurns += 1;
    if (player.unluckyTurns > 6) {
      warpMain(player, startNodeId());
      emit(state, events, "valley_exit", player.name + "恶人谷期满，被送回襄阳城门。", { playerId: player.id });
    }
  }
  if (player.heroId === "huangrong" && player.turnsTaken % 5 === 0) {
    chargePlayer(state, player, 60);
    emit(state, events, "debuff_trigger", "黄蓉嘴馋，花六十两买叫花鸡。", { playerId: player.id, amount: -60 });
  }
  if (player.jailTurns > 0) {
    if (player.items.includes("shrink_bone")) {
      if (player.isAI) {
        takeItem(player, "shrink_bone");
        player.jailTurns = 0;
        emit(state, events, "jail_escape", player.name + "使出缩骨功，离开大牢。", { playerId: player.id, itemId: "shrink_bone" });
      } else {
        state.phase = "AWAITING_JAIL";
        state.pending = { kind: "jail_escape" };
        emit(state, events, "jail_prompt", player.name + "身在大牢，可用缩骨功秘籍出狱。", { playerId: player.id });
        return;
      }
    } else {
      player.jailTurns -= 1;
      player.expression = "dizzy";
      emit(state, events, "jail_skip", player.name + "困在大牢，跳过本回合。", { playerId: player.id });
      finishTurn(state, events);
      return;
    }
  }
  if (player.sleepTurns > 0) {
    player.sleepTurns -= 1;
    player.expression = "dizzy";
    emit(state, events, "sleep_skip", player.name + "昏睡未醒，跳过本回合。", { playerId: player.id });
    finishTurn(state, events);
    return;
  }
  if (player.heroId === "dongfang" && player.turnsTaken % 6 === 0) {
    emit(state, events, "dongfang_skip", "东方不败闭关绣花，本回合歇手。", { playerId: player.id });
    finishTurn(state, events);
    return;
  }
  state.phase = "PRE_ROLL";
  state.pending = null;
}

// Open the first turn of a freshly created match
export function startMatch(state: GameState): CommandResult {
  activateBoard(boardIdFromSaved(state));
  const next = cloneState(state);
  const events: GameEvent[] = [];
  beginTurn(next, events);
  return { state: next, events };
}

// Use one 秘籍 before rolling
function useItem(state: GameState, events: GameEvent[], cmd: Extract<GameCommand, { type: "USE_ITEM" }>): CommandResult {
  const player = actor(state);
  if (state.phase !== "PRE_ROLL") return reject(state, events, "现在不能用秘籍。");
  if (player.zone === "unlucky" && player.heroId !== "zhangwuji") return reject(state, events, "恶人谷中秘籍被封。");
  if (!player.items.includes(cmd.itemId)) return reject(state, events, "行囊里没有这件秘籍。");
  const target = cmd.targetPlayerId !== undefined ? state.players[cmd.targetPlayerId] : undefined;
  if (ATTACK_ITEMS.includes(cmd.itemId) && player.heroId === "guojing" && target?.heroId === "huangrong") {
    return reject(state, events, "蓉儿，我怎么舍得打你！");
  }
  if (cmd.itemId === "teleport") {
    const dest = cmd.targetNodeId;
    if (!dest || nodeById(dest).zone !== "main") return reject(state, events, "缩地成寸只能去主城格子。");
    takeItem(player, cmd.itemId);
    player.lastNodeId = player.nodeId;
    player.nodeId = dest;
    player.zone = "main";
    emit(state, events, "item_cast", player.name + "缩地成寸，落到" + nodeById(dest).name + "。", { playerId: player.id, itemId: cmd.itemId, nodeId: dest });
    resolveLanding(state, events);
    return { state, events };
  }
  if (cmd.itemId === "control_dice") {
    const steps = cmd.chosenSteps ?? 0;
    const span = diceSpan(player);
    if (steps < span.min || steps > span.max) return reject(state, events, "控步点数超出范围。");
    takeItem(player, cmd.itemId);
    player.controlSteps = steps;
    emit(state, events, "item_cast", player.name + "控步骰锁定" + steps + "步。", { playerId: player.id, itemId: cmd.itemId });
    return { state, events };
  }
  if (cmd.itemId === "fly_cloud") {
    takeItem(player, cmd.itemId);
    player.flyTurns = 2;
    emit(state, events, "item_cast", player.name + "踏上梯云纵。", { playerId: player.id, itemId: cmd.itemId });
    return { state, events };
  }
  if (cmd.itemId === "clone_split") {
    takeItem(player, cmd.itemId);
    player.cloneTurns = 3;
    emit(state, events, "item_cast", player.name + "使出左右互搏。", { playerId: player.id, itemId: cmd.itemId });
    return { state, events };
  }
  if (cmd.itemId === "reverse_rent") {
    takeItem(player, cmd.itemId);
    player.reverseTurns = 2;
    emit(state, events, "item_cast", player.name + "张开斗转星移。", { playerId: player.id, itemId: cmd.itemId });
    return { state, events };
  }
  if (cmd.itemId === "roadblock") {
    takeItem(player, cmd.itemId);
    state.roadblockNode = player.nodeId;
    state.roadblockOwner = player.id;
    emit(state, events, "item_cast", player.name + "在" + nodeById(player.nodeId).name + "放下缩骨障。", { playerId: player.id, itemId: cmd.itemId });
    return { state, events };
  }
  if (cmd.itemId === "equalize_cash") {
    takeItem(player, cmd.itemId);
    equalizeCash(state, events);
    return { state, events };
  }
  if (cmd.itemId === "time_bomb" || cmd.itemId === "sleep_spell" || cmd.itemId === "swap_pos" || cmd.itemId === "finger_snipe") {
    if (!target || !target.alive || target.id === player.id) return reject(state, events, "请选择一名对手。");
    if (cmd.itemId === "finger_snipe" && hopDistance(player.nodeId, target.nodeId) > 6) return reject(state, events, "对手不在六格之内。");
    takeItem(player, cmd.itemId);
    if (cmd.itemId === "time_bomb") {
      target.bombTurns = 3;
      emit(state, events, "item_cast", player.name + "把雷火弹贴到" + target.name + "身上。", { playerId: player.id, itemId: cmd.itemId });
    } else if (cmd.itemId === "sleep_spell") {
      target.sleepTurns = 2;
      emit(state, events, "item_cast", target.name + "中了移魂大法。", { playerId: player.id, itemId: cmd.itemId });
    } else if (cmd.itemId === "swap_pos") {
      const nodeId = player.nodeId;
      const zone = player.zone;
      player.nodeId = target.nodeId;
      player.zone = target.zone;
      player.lastNodeId = null;
      target.nodeId = nodeId;
      target.zone = zone;
      target.lastNodeId = null;
      emit(state, events, "item_cast", player.name + "与" + target.name + "乾坤大挪移。", { playerId: player.id, itemId: cmd.itemId });
    emit(state, events, "SKILL_CUTIN", "乾坤大挪移！", { playerId: player.id, itemId: cmd.itemId });
    } else {
      const drop = Math.min(300, target.cash);
      target.cash -= drop;
      const land = knockbackNode(target, 3);
      target.lastNodeId = target.nodeId;
      target.nodeId = land;
      if (drop > 0) state.pouches.push({ nodeId: land, amount: drop });
      emit(state, events, "item_cast", player.name + "弹指神通击退" + target.name + "。", { playerId: player.id, itemId: cmd.itemId, amount: drop });
    }
    return { state, events };
  }
  if (cmd.itemId === "demon_edict") {
    const mode = cmd.edictMode ?? (cmd.targetNodeId ? "buy" : "demolish");
    if (mode === "buy") {
      const prop = propertyAt(state, player.nodeId);
      if (!prop || prop.owner === null || prop.owner === player.id || prop.level > 2) return reject(state, events, "脚下没有可强买的对手低级地盘。");
      const owner = state.players[prop.owner]!;
      if (player.heroId === "guojing" && owner.heroId === "huangrong") return reject(state, events, "蓉儿，我怎么舍得打你！");
      const price = silver((nodeById(player.nodeId).basePrice ?? 0) * 0.5);
      if (player.cash < price) return reject(state, events, "银两不够强买。");
      takeItem(player, cmd.itemId);
      player.cash -= price;
      creditPlayer(owner, price);
      prop.owner = player.id;
      if (prop.level < 1) prop.level = 1;
      emit(state, events, "item_cast", player.name + "半价强买" + nodeById(player.nodeId).name + "。", { playerId: player.id, itemId: cmd.itemId });
      return { state, events };
    }
    if (!target || target.id === player.id) return reject(state, events, "请选择要强拆的对手。");
    const prop = state.properties.find((entry) => entry.owner === target.id && entry.level > 0);
    if (!prop) return reject(state, events, "对方没有可拆的建筑。");
    takeItem(player, cmd.itemId);
    prop.level = Math.max(1, prop.level - 2);
    emit(state, events, "item_cast", player.name + "东方令箭拆了" + target.name + "的" + nodeById(prop.nodeId).name + "。", { playerId: player.id, itemId: cmd.itemId });
    return { state, events };
  }
  return reject(state, events, "未知秘籍。");
}

// Jump a debug match to round n, or crown a winner when n passes the last round
function jumpToRound(state: GameState, events: GameEvent[], round: number): void {
  state.round = Math.max(1, round);
  state.month = Math.floor((state.round - 1) / 4) + 1;
  emit(state, events, "cheat_unlock", "回合定为第" + state.round + "回合。");
  if (state.maxRounds && state.round > state.maxRounds) crownByWorth(state, events);
  else if (state.mode === "bankruptcy" && state.round > 48) crownByWorth(state, events);
}

// Apply a cheat code for the current seat
function applyCheat(state: GameState, events: GameEvent[], code: string): CommandResult {
  const key = normalizeCheat(code);
  if (!key) return reject(state, events, "没有这句秘籍。");
  const player = actor(state);
  if (key.startsWith("DICE:") || key.startsWith("CASH:") || key.startsWith("ROUND:") || key.startsWith("OPEN:") || key.startsWith("STOCK:") || key === "CHEST" || key === "DEED") {
    if (!state.debugCheats || state.onlineRoom) return reject(state, events, "这句秘籍现在不能用。");
    if (key === "OPEN:SHOP") {
      openShopSheet(state, events);
      return { state, events };
    }
    if (key === "OPEN:BANK") {
      openBankSheet(state, events);
      return { state, events };
    }
    if (key.startsWith("STOCK:")) {
      const itemId = itemFromStock(key.slice(6));
      if (!itemId) return reject(state, events, "柜上没有这件秘籍。");
      state.forcedShopItem = itemId;
      openShopSheet(state, events);
      emit(state, events, "cheat_unlock", "百宝阁摆出" + itemById(itemId).name + "。", { itemId });
      return { state, events };
    }
    if (key === "CHEST") {
      openChest(state, events);
      return { state, events };
    }
    if (key === "DEED") {
      if (!openDeedSheet(state, events)) return reject(state, events, "城里已经没有空地契。");
      return { state, events };
    }
    const amount = cheatAmount(key);
    if (amount === null) return reject(state, events, "没有这句秘籍。");
    if (key.startsWith("DICE:")) {
      state.debugRoll = amount;
      emit(state, events, "cheat_unlock", "下一掷定为" + amount + "点。");
    } else if (key.startsWith("ROUND:")) {
      jumpToRound(state, events, amount);
    } else {
      player.cash = amount;
      emit(state, events, "cheat_unlock", player.name + "现银定为" + amount + "两。", { playerId: player.id, amount });
    }
    return { state, events };
  }
  if (key === "GO2DOCTOR2") {
    state.stepControl = true;
    emit(state, events, "cheat_unlock", "神行步法开启，可自选步数。");
  } else if (key === "GO2MOREMONEY") {
    creditPlayer(player, 2000);
    emit(state, events, "cheat_unlock", player.name + "富可敌国，得两千两。", { playerId: player.id, amount: 2000 });
  } else if (key === "GO2ALLTOOLS") {
    player.items = [];
    for (const itemId of TOP_ITEMS) giveItem(player, itemId);
    emit(state, events, "cheat_unlock", player.name + "神功大成，行囊已满。", { playerId: player.id });
  } else if (key === "GO2DONGFANG") {
    state.dongfangUnlocked = true;
    emit(state, events, "cheat_unlock", "葵花宝典现世，东方不败出山。");
  } else if (key === "DEBUGWIN") {
    for (const rival of state.players) {
      if (rival.id === player.id) continue;
      rival.cash = 0;
      rival.bank = 0;
      rival.alive = false;
      for (const prop of state.properties) {
        if (prop.owner === rival.id) {
          prop.owner = null;
          prop.level = 0;
          prop.invested = 0;
        }
      }
    }
    state.phase = "GAME_OVER";
    state.winnerIds = [player.id];
    emit(state, events, "game_over", player.name + "以调试口令获胜。");
  }
  return { state, events };
}

// Apply one command to a cloned state and return the new state plus events
export function applyCommand(input: GameState, cmd: GameCommand): CommandResult {
  activateBoard(boardIdFromSaved(input));
  const state = cloneState(input);
  const events: GameEvent[] = [];
  if (state.phase === "GAME_OVER" && cmd.type !== "SUBMIT_CHEAT") return reject(state, events, "本局已结束。");

  if (cmd.type === "SUBMIT_CHEAT") return applyCheat(state, events, cmd.code);

  if (cmd.type === "JAIL_ESCAPE") {
    if (!ownsTurn(state, cmd.playerId)) return reject(state, events, "还没轮到你。");
    if (state.phase !== "AWAITING_JAIL" || state.pending?.kind !== "jail_escape") return reject(state, events, "现在不用出狱。");
    const player = actor(state);
    state.pending = null;
    if (cmd.accept) {
      if (!player.items.includes("shrink_bone")) return reject(state, events, "行囊里没有缩骨功秘籍。");
      takeItem(player, "shrink_bone");
      player.jailTurns = 0;
      state.phase = "PRE_ROLL";
      emit(state, events, "jail_escape", player.name + "使出缩骨功，离开大牢。", { playerId: player.id, itemId: "shrink_bone" });
      return { state, events };
    }
    player.jailTurns = Math.max(0, player.jailTurns - 1);
    emit(state, events, "jail_skip", player.name + "困在大牢，跳过本回合。", { playerId: player.id });
    finishTurn(state, events);
    return { state, events };
  }

  if (cmd.type === "USE_ITEM") {
    if (!ownsTurn(state, cmd.playerId)) return reject(state, events, "还没轮到你。");
    return useItem(state, events, cmd);
  }

  if (cmd.type === "ROLL_DICE") {
    if (!ownsTurn(state, cmd.playerId)) return reject(state, events, "还没轮到你。");
    if (state.phase !== "PRE_ROLL") return reject(state, events, "现在不能掷骰。");
    const player = actor(state);
    const span = diceSpan(player);
    let steps = player.controlSteps;
    if (steps === null && state.debugCheats && !state.onlineRoom && state.debugRoll !== null) {
      steps = state.debugRoll;
      state.debugRoll = null;
    }
    if (steps === null && (state.stepControl || cmd.cheatSteps !== undefined) && cmd.cheatSteps !== undefined) {
      steps = cmd.cheatSteps;
    }
    if (steps === null && cmd.aim !== undefined && Number.isFinite(cmd.aim)) steps = throwAimed(state, cmd.aim, cmd.grip ?? "loose", span);
    let paid: SpinPay | null = null;
    if (steps === null && cmd.spin) {
      if (machineFor(state, player, span) !== cmd.spin.machine || !spinIsLegal(cmd.spin)) return reject(state, events, "机台没有这样停过。");
      paid = settleSpin(cmd.spin, jackpotOf(state));
      steps = paid.steps;
    }
    if (steps === null) steps = nextInt(state, span.min, span.max);
    if (!paid) steps = Math.max(span.min, Math.min(span.max, steps));
    state.lastSpin = paid ? cmd.spin : null;
    player.controlSteps = null;
    state.lastDice = [steps];
    state.lastSteps = steps;
    state.remainingSteps = steps;
    player.expression = "idle";
    emit(state, events, "dice_roll", player.name + "掷出" + steps + "点。", { playerId: player.id, amount: steps });
    if (cmd.grip === "sharp" && cmd.aim !== undefined && isCalendar(state)) {
      creditPlayer(player, SHARP_TIP);
      emit(state, events, "sharp_throw", player.name + "出手神准，看客赏银" + SHARP_TIP + "两。", { playerId: player.id, amount: SHARP_TIP });
    }
    if (paid) paySpin(state, events, player, paid);
    if (player.heroId === "guojing" && steps === 1 && player.zone === "main") {
      chargePlayer(state, player, 100);
      emit(state, events, "debuff_trigger", "郭靖发呆，被拿走一百两。", { playerId: player.id, amount: -100 });
    }
    state.phase = "MOVING";
    continueMove(state, events);
    return { state, events };
  }

  if (cmd.type === "PARRY") {
    if (!ownsTurn(state, cmd.playerId)) return reject(state, events, "还没轮到你。");
    if (state.phase !== "AWAITING_PARRY" || state.pending?.kind !== "parry") return reject(state, events, "现在没人拦路。");
    const share = PARRY_SHARE[cmd.grade];
    if (share === undefined) return reject(state, events, "招式不明。");
    const player = actor(state);
    const { nodeId, ownerId, toll } = state.pending;
    const due = silver(toll * share);
    state.pending = null;
    if (cmd.grade === "perfect" || cmd.grade === "good") emit(state, events, "parry_win", player.name + (cmd.grade === "perfect" ? "妙招化解" : "卸去几分力") + "，少付" + (toll - due) + "两。", { playerId: player.id, amount: toll - due, nodeId });
    if (cmd.grade === "miss") emit(state, events, "parry_miss", player.name + "招式落空，多付" + (due - toll) + "两。", { playerId: player.id, amount: toll - due, nodeId });
    payToll(state, events, player, state.players[ownerId]!, nodeId, due);
    finishTurn(state, events);
    return { state, events };
  }

  if (cmd.type === "CHOOSE_DIRECTION") {
    if (!ownsTurn(state, cmd.playerId)) return reject(state, events, "还没轮到你。");
    if (state.phase !== "AWAITING_DIRECTION" || state.pending?.kind !== "direction") return reject(state, events, "现在不用选路。");
    if (!state.pending.choices.includes(cmd.nextNodeId)) return reject(state, events, "这条路走不通。");
    state.pending = null;
    state.phase = "MOVING";
    stepOnto(state, events, cmd.nextNodeId);
    if (state.phase === "MOVING") continueMove(state, events);
    return { state, events };
  }

  if (cmd.type === "PASS_BANK" || cmd.type === "PASS_BANK_ACTION") {
    if (!ownsTurn(state, cmd.playerId)) return reject(state, events, "还没轮到你。");
    if (state.phase !== "AWAITING_PASS_BANK") return reject(state, events, "现在没有路过钱庄。");
    const player = actor(state);
    if (cmd.mode === "DEPOSIT") {
      const amount = Math.min(player.cash, Math.max(0, silver(cmd.amount ?? player.cash)));
      player.cash -= amount;
      player.bank += amount;
      emit(state, events, "bank_deposit", player.name + "存入" + amount + "两。", { playerId: player.id, amount });
    } else if (cmd.mode === "WITHDRAW") {
      const amount = Math.min(player.bank, Math.max(0, silver(cmd.amount ?? player.bank)));
      player.bank -= amount;
      player.cash += amount;
      emit(state, events, "bank_withdraw", player.name + "取出" + amount + "两。", { playerId: player.id, amount });
    }
    resumeAfterInterrupt(state, events);
    return { state, events };
  }

  if (cmd.type === "PASS_SHOP" || cmd.type === "PASS_SHOP_ACTION") {
    if (!ownsTurn(state, cmd.playerId)) return reject(state, events, "还没轮到你。");
    if (state.phase !== "AWAITING_PASS_SHOP" || state.pending?.kind !== "shop") return reject(state, events, "现在没有路过百宝阁。");
    const player = actor(state);
    const pending = state.pending;
    if (cmd.action === "BUY") {
      if (pending.bought) return reject(state, events, "这次路过已经买过一件。");
      if (!cmd.itemId || !pending.offers.includes(cmd.itemId)) return reject(state, events, "柜上没有这件秘籍。");
      const quote = shopQuote(player, itemById(cmd.itemId).price);
      const price = quote.silver;
      if (player.cash < price) return reject(state, events, "银两不够。");
      if (!giveItem(player, cmd.itemId)) return reject(state, events, "行囊已满。");
      player.cash -= price;
      player.coins -= quote.coins;
      pending.bought = true;
      emit(state, events, "shop_buy", "购得 " + itemById(cmd.itemId).name + " " + (-price) + " 两" + (quote.coins > 0 ? "，铜钱 -" + quote.coins : ""), { playerId: player.id, itemId: cmd.itemId, amount: -price });
      resumeAfterInterrupt(state, events);
      return { state, events };
    }
    if (cmd.action === "SELL") {
      if (pending.sold) return reject(state, events, "这次路过已经卖过一件。");
      if (!cmd.itemId || !player.items.includes(cmd.itemId)) return reject(state, events, "行囊里没有这件秘籍。");
      takeItem(player, cmd.itemId);
      const gain = itemById(cmd.itemId).sellPrice;
      creditPlayer(player, gain);
      pending.sold = true;
      emit(state, events, "shop_sell", player.name + "卖出" + itemById(cmd.itemId).name + "，得" + gain + "两。", { playerId: player.id, itemId: cmd.itemId, amount: gain });
      return { state, events };
    }
    resumeAfterInterrupt(state, events);
    return { state, events };
  }

  if (cmd.type === "BUY_OR_UPGRADE") {
    if (!ownsTurn(state, cmd.playerId)) return reject(state, events, "还没轮到你。");
    if (state.phase !== "AWAITING_LAND_CHOICE" || !state.pending) return reject(state, events, "现在没有地契可盖章。");
    const player = actor(state);
    if (!cmd.accept) {
      emit(state, events, "land_skip", player.name + "拱手作罢。", { playerId: player.id });
      finishTurn(state, events);
      return { state, events };
    }
    if (state.pending.kind === "buy") {
      const prop = propertyAt(state, state.pending.nodeId)!;
      if (player.cash < state.pending.price) return reject(state, events, "银两不够买地。");
      player.cash -= state.pending.price;
      prop.owner = player.id;
      prop.level = 1;
      prop.invested = state.pending.price;
      player.tilesBought += 1;
      emit(state, events, "buy_land", player.name + "买下" + nodeById(prop.nodeId).name + "。", { playerId: player.id, nodeId: prop.nodeId, amount: -state.pending.price });
      finishTurn(state, events);
      return { state, events };
    }
    if (state.pending.kind === "upgrade") {
      const prop = propertyAt(state, state.pending.nodeId)!;
      const room = Math.max(0, 4 - prop.level);
      const levels = Math.min(room, cmd.levels === 2 && state.pending.maxLevels >= 2 ? 2 : 1);
      if (levels < 1) return reject(state, events, "这座产业已经升到顶了。");
      let cost = 0;
      for (let i = 1; i <= levels; i++) cost += upgradeCost(player, nodeById(prop.nodeId).basePrice ?? 0, prop.level + i);
      if (player.cash < cost) return reject(state, events, "银两不够升级。");
      player.cash -= cost;
      prop.level += levels;
      prop.invested += cost;
      emit(state, events, "upgrade_land", player.name + "把" + nodeById(prop.nodeId).name + "升到" + prop.level + "级。", { playerId: player.id, nodeId: prop.nodeId, amount: -cost });
      finishTurn(state, events);
      return { state, events };
    }
    return reject(state, events, "地契状态不对。");
  }

  if (cmd.type === "PICK_CHEST" || cmd.type === "CHEST_PICK") {
    if (!ownsTurn(state, cmd.playerId)) return reject(state, events, "还没轮到你。");
    if (state.phase !== "AWAITING_CHEST" || state.pending?.kind !== "chest") return reject(state, events, "现在没有宝箱可开。");
    const kind = state.pending.chests[cmd.index];
    if (!kind) return reject(state, events, "没有这口箱子。");
    applyChest(state, events, kind);
    if (state.dayEvent) resumeDay(state, events);
    else resumeAfterChest(state, events);
    return { state, events };
  }

  if (cmd.type === "MINIGAME_COMPLETE" || cmd.type === "MINIGAME_RESULT") {
    if (state.phase !== "AWAITING_MINIGAME" || state.pending?.kind !== "minigame") return reject(state, events, "现在没有比武。");
    const gameId = cmd.gameId ?? state.pending.gameId;
    const rankings = cmd.rankings && cmd.rankings.length > 0 ? cmd.rankings : resolveMiniGame(state, gameId);
    rankings.forEach((id, rank) => {
      const player = state.players[Number(id)];
      if (!player || !player.alive) return;
      const payout = scaledPayout(player, rank);
      creditPlayer(player, payout);
      emit(state, events, rank === 0 ? "minigame_win" : "minigame_lose", player.name + "比武第" + (rank + 1) + "，得" + payout + "两。", {
        playerId: player.id,
        amount: payout,
      });
    });
    if (state.dayEvent) resumeDay(state, events);
    else finishTurn(state, events);
    return { state, events };
  }

  return reject(state, events, "未知指令。");
}

// Let the AI finish every decision in the current turn
export function playAiTurn(state: GameState): CommandResult {
  let current = state;
  const events: GameEvent[] = [];
  const seat = current.currentPlayer;
  for (let i = 0; i < 40; i++) {
    if (current.phase === "GAME_OVER") break;
    if (current.currentPlayer !== seat && current.phase === "PRE_ROLL") break;
    if (current.currentPlayer !== seat && current.phase !== "PRE_ROLL") break;
    const player = current.players[current.currentPlayer]!;
    if (!player.isAI && current.phase === "PRE_ROLL") break;
    if (!player.isAI && current.phase !== "PRE_ROLL") break;
    const cmd = chooseAiCommand(current);
    const result = applyCommand(current, cmd);
    current = result.state;
    events.push(...result.events);
    if (result.events.some((event) => event.type === "reject")) break;
    if (current.currentPlayer !== seat) break;
  }
  return { state: current, events };
}
