import { HIGH_SHRINES, NORMAL_SHRINES, shrineById } from "../data/shrines.ts";
import { ITEM_IDS } from "../data/items.ts";
import { tileDef } from "../data/mapV1.ts";
import { attackDamage, fortuneBonus, hasJiuYang } from "./characters.ts";
import { emit, silver } from "./events.ts";
import { nextFloat, nextInt, pickOne } from "./rng.ts";
import type { BankActionKind, GameEvent, GameState, ItemId, PlayerState, ShrineId } from "./types.ts";

// Pocket cash plus bank, used for bankruptcy tests
export function liquidAssets(player: PlayerState): number {
  return player.cash + player.bank;
}

// Pull bank silver into cash only when a mandatory payment needs it
export function autoWithdraw(player: PlayerState, owed: number): void {
  if (player.cash >= owed || player.bank <= 0) return;
  const need = owed - player.cash;
  const take = Math.min(player.bank, need);
  player.bank -= take;
  player.cash += take;
}

// Sell cheapest deeds at 70% invested value until cash covers owed or none remain
export function liquidate(state: GameState, player: PlayerState, owed: number, events: GameEvent[]): void {
  autoWithdraw(player, owed);
  while (player.cash < owed) {
    const owned = state.tiles
      .filter((t) => t.owner === player.id)
      .sort((a, b) => a.invested - b.invested || a.index - b.index);
    const tile = owned[0];
    if (!tile) break;
    const refund = silver(tile.invested * 0.7);
    player.cash += refund;
    emit(state, events, "liquidate", player.name + " 典当 " + tileDef(tile.index).name + "，收回 " + refund + " 两。", {
      playerId: player.id,
      tile: tile.index,
      amount: refund,
    });
    tile.owner = null;
    tile.level = 0;
    tile.invested = 0;
    tile.ironTurns = 0;
    tile.ironOwner = null;
  }
}

// Retire a hero, free their tiles, and crown the last survivor
export function retirePlayer(state: GameState, player: PlayerState, events: GameEvent[]): void {
  player.alive = false;
  player.cash = 0;
  player.expression = "dizzy";
  player.banter = "江湖路远，就此别过。";
  for (const tile of state.tiles) {
    if (tile.owner === player.id) {
      tile.owner = null;
      tile.level = 0;
      tile.invested = 0;
      tile.ironTurns = 0;
      tile.ironOwner = null;
    }
    if (tile.poisonOwner === player.id) tile.poisonOwner = null;
  }
  emit(state, events, "retire", player.name + " 银两耗尽，退出江湖。", { playerId: player.id });
  const alive = state.players.filter((p) => p.alive);
  if (alive.length <= 1) {
    state.phase = "GAME_OVER";
    state.winnerIds = alive.map((p) => p.id);
    state.pending = null;
    emit(state, events, "game_over", (alive[0]?.name ?? "无人") + " 笑到最后。", { playerId: alive[0]?.id });
  }
}

// Charge a mandatory cost, liquidating and possibly retiring the payer
export function chargeMandatory(
  state: GameState,
  player: PlayerState,
  amount: number,
  events: GameEvent[],
  creditor: PlayerState | null,
): boolean {
  const owed = Math.max(0, silver(amount));
  if (owed <= 0) return true;
  liquidate(state, player, owed, events);
  if (player.cash >= owed) {
    player.cash -= owed;
    if (creditor) creditor.cash += owed;
    player.tollsPaid += creditor ? owed : 0;
    if (creditor) creditor.tollsEarned += owed;
    return true;
  }
  const paid = Math.max(0, player.cash);
  player.cash = 0;
  if (creditor) creditor.cash += paid;
  retirePlayer(state, player, events);
  return false;
}

// Apply a 钱庄 deposit or withdrawal
export function applyBankAction(state: GameState, player: PlayerState, action: BankActionKind, amount: number | undefined, events: GameEvent[]): string | null {
  if (action === "done") return null;
  if (action === "deposit") {
    const n = silver(amount ?? 1000);
    if (n <= 0 || player.cash < n) return "现金不足，无法存入。";
    player.cash -= n;
    player.bank += n;
    emit(state, events, "bank_deposit", player.name + " 存入 " + n + " 两。", { playerId: player.id, amount: n });
    return null;
  }
  if (action === "withdraw") {
    const n = silver(amount ?? 1000);
    if (n <= 0 || player.bank < n) return "存款不足，无法取出。";
    player.bank -= n;
    player.cash += n;
    emit(state, events, "bank_withdraw", player.name + " 取出 " + n + " 两。", { playerId: player.id, amount: n });
    return null;
  }
  if (action === "half") {
    const n = Math.floor(player.cash / 2);
    if (n <= 0) return "没有可存的现金。";
    player.cash -= n;
    player.bank += n;
    emit(state, events, "bank_deposit", player.name + " 存入一半现金 " + n + " 两。", { playerId: player.id, amount: n });
    return null;
  }
  if (action === "all_in") {
    const n = player.cash;
    if (n <= 0) return "没有可存的现金。";
    player.bank += n;
    player.cash = 0;
    emit(state, events, "bank_deposit", player.name + " 将现金全部存入钱庄。", { playerId: player.id, amount: n });
    return null;
  }
  if (action === "all_out") {
    const n = player.bank;
    if (n <= 0) return "钱庄没有存款。";
    player.cash += n;
    player.bank = 0;
    emit(state, events, "bank_withdraw", player.name + " 取出全部存款。", { playerId: player.id, amount: n });
    return null;
  }
  return "未知的钱庄操作。";
}

// Choose which 奇遇 scroll appears on this tile
export function rollShrine(state: GameState, tile: number): ShrineId {
  if (tileDef(tile).kind === "huashan") return pickOne(state, HIGH_SHRINES);
  return pickOne(state, NORMAL_SHRINES);
}

// Grant silver with 杨过 fortune bonus
function grantFortune(player: PlayerState, base: number): number {
  const gained = silver(base * fortuneBonus(player));
  player.cash += gained;
  return gained;
}

// Try to add an item if a slot is free
export function tryGiveItem(player: PlayerState, itemId: ItemId): boolean {
  const slots = player.heroId === "dongfang" ? 6 : 4;
  if (player.items.length >= slots) return false;
  player.items.push(itemId);
  return true;
}

// Resolve one shrine choice. Returns an error string when the choice cannot be paid.
export function resolveShrineChoice(
  state: GameState,
  player: PlayerState,
  shrineId: ShrineId,
  choice: 0 | 1 | 2,
  events: GameEvent[],
): string | null {
  const shrine = shrineById(shrineId);
  const label = shrine.choices[choice]!.label;

  if (shrineId === "saodiseng") {
    if (choice === 0) {
      const gained = grantFortune(player, 1200);
      emit(state, events, "shrine", player.name + " 请教内功，获得 " + gained + " 两。", { playerId: player.id, amount: gained });
    } else if (choice === 1) {
      if (!tryGiveItem(player, "qinggong_shoes")) player.cash += 700;
      emit(state, events, "shrine", player.name + " 求得轻功。", { playerId: player.id, itemId: "qinggong_shoes" });
    } else {
      player.cash -= 400;
      player.bonusSteps = 2;
      emit(state, events, "shrine", player.name + " 帮忙扫地，失去 400 两，下回多走 2 步。", { playerId: player.id, amount: -400 });
    }
  } else if (shrineId === "beggar") {
    if (choice === 0) {
      if (player.cash < 300) return "现金不足 300 两。";
      player.cash -= 300;
      if (!tryGiveItem(player, "jade_honey")) player.cash += 600;
      emit(state, events, "shrine", player.name + " 施舍老乞丐，获得玉蜂浆。", { playerId: player.id });
    } else if (choice === 1) {
      if (player.cash < 200) return "现金不足 200 两。";
      player.cash -= 200;
      const gained = grantFortune(player, 700);
      emit(state, events, "shrine", player.name + " 请乞丐喝酒，净得银两。", { playerId: player.id, amount: gained - 200 });
    } else if (player.items.length > 0) {
      const idx = nextInt(state, 0, player.items.length - 1);
      const lost = player.items.splice(idx, 1)[0]!;
      emit(state, events, "shrine", player.name + " 被乞丐摸走了 " + lost + "。", { playerId: player.id, itemId: lost });
    } else {
      player.cash -= 500;
      emit(state, events, "shrine", player.name + " 被乞丐拿走 500 两。", { playerId: player.id, amount: -500 });
    }
  } else if (shrineId === "huashan_cave") {
    if (choice === 0) {
      if (nextFloat(state) < 0.5) {
        const gained = grantFortune(player, 3000);
        emit(state, events, "shrine", player.name + " 华山探宝得手，获得 " + gained + " 两。", { playerId: player.id, amount: gained });
      } else {
        player.cash -= 1500;
        emit(state, events, "shrine", player.name + " 华山探宝失手，失去 1,500 两。", { playerId: player.id, amount: -1500 });
      }
    } else if (choice === 1) {
      const gained = grantFortune(player, 800);
      emit(state, events, "shrine", player.name + " 谨慎取金，获得 " + gained + " 两。", { playerId: player.id, amount: gained });
    } else {
      emit(state, events, "shrine", player.name + " 离开华山秘洞。", { playerId: player.id });
    }
  } else if (shrineId === "gaibang") {
    if (choice === 0) {
      if (player.cash < 1000) return "现金不足 1,000 两。";
      player.cash -= 1000;
      for (const rival of state.players) {
        if (!rival.alive || rival.id === player.id) continue;
        const pay = Math.min(350, Math.max(0, rival.cash));
        rival.cash -= pay;
        player.cash += pay;
      }
      emit(state, events, "shrine", player.name + " 捐助丐帮，对手纷纷解囊。", { playerId: player.id });
    } else if (choice === 1) {
      if (player.cash < 300) return "现金不足 300 两。";
      player.cash -= 300;
      if (!tryGiveItem(player, "turtle_breath")) player.cash += 600;
      emit(state, events, "shrine", player.name + " 小捐一笔，获得龟息功。", { playerId: player.id });
    } else {
      for (const rival of state.players) {
        if (!rival.alive || rival.id === player.id) continue;
        const pay = Math.min(120, Math.max(0, player.cash));
        player.cash -= pay;
        rival.cash += pay;
      }
      emit(state, events, "shrine", player.name + " 拒绝募捐，被讨去一些散碎银子。", { playerId: player.id });
    }
  } else if (shrineId === "peach_array") {
    if (choice === 0) {
      const delta = nextInt(state, 0, 1) === 0 ? 3 : -2;
      player.position = (player.position + delta + 28) % 28;
      if (nextFloat(state) < 0.5) player.cash -= 800;
      emit(state, events, "shrine", player.name + " 硬闯桃花阵，落到 " + tileDef(player.position).name + "。", {
        playerId: player.id,
        tile: player.position,
      });
    } else if (choice === 1) {
      if (player.cash < 600) return "现金不足 600 两。";
      player.cash -= 600;
      if (!tryGiveItem(player, "control_dice")) player.cash += 800;
      emit(state, events, "shrine", player.name + " 请教阵法，获得控步骰。", { playerId: player.id });
    } else {
      player.position = (player.position - 2 + 28) % 28;
      emit(state, events, "shrine", player.name + " 绕开桃花阵。", { playerId: player.id, tile: player.position });
    }
  } else if (shrineId === "bounty") {
    if (choice === 0) {
      const gained = grantFortune(player, 1800);
      player.stunned += 1;
      emit(state, events, "shrine", player.name + " 接下镖银 " + gained + " 两，下回合需要养伤。", { playerId: player.id, amount: gained });
    } else if (choice === 1) {
      const rich = richestRival(state, player.id);
      if (rich) {
        const pay = Math.min(700, Math.max(0, rich.cash));
        rich.cash -= pay;
        player.cash += pay;
        emit(state, events, "shrine", player.name + " 举报恶人，取回 " + pay + " 两。", { playerId: player.id, amount: pay });
      }
    } else {
      emit(state, events, "shrine", player.name + " 撕掉悬赏令。", { playerId: player.id });
    }
  } else if (shrineId === "auction") {
    if (choice === 0) {
      if (player.cash < 2000) return "现金不足 2,000 两。";
      player.cash -= 2000;
      tryGiveItem(player, pickOne(state, ITEM_IDS));
      tryGiveItem(player, pickOne(state, ITEM_IDS));
      emit(state, events, "shrine", player.name + " 拍下两本秘籍。", { playerId: player.id, amount: -2000 });
    } else if (choice === 1) {
      if (player.cash < 800) return "现金不足 800 两。";
      player.cash -= 800;
      tryGiveItem(player, pickOne(state, ITEM_IDS));
      emit(state, events, "shrine", player.name + " 捡漏一本秘籍。", { playerId: player.id, amount: -800 });
    } else {
      emit(state, events, "shrine", player.name + " 在拍卖会上只看不买。", { playerId: player.id });
    }
  } else if (shrineId === "zijin") {
    if (choice === 0) {
      const gained = grantFortune(player, 2500);
      if (player.items.length > 0) player.items.pop();
      emit(state, events, "shrine", player.name + " 进宫面圣，获得 " + gained + " 两。", { playerId: player.id, amount: gained });
    } else if (choice === 1) {
      player.cash -= 500;
      emit(state, events, "shrine", player.name + " 溜出紫禁，失去 500 两。", { playerId: player.id, amount: -500 });
    } else {
      const rich = richestRival(state, player.id);
      if (rich) {
        const pay = Math.min(1000, Math.max(0, rich.cash));
        rich.cash -= pay;
        player.cash += pay;
      }
      if (nextFloat(state) < 0.3) player.cash -= 1500;
      emit(state, events, "shrine", player.name + " 在紫禁风波里浑水摸鱼。", { playerId: player.id });
    }
  }

  player.banter = label;
  player.expression = "happy";
  return null;
}

// Find the richest living rival by pocket cash
export function richestRival(state: GameState, playerId: number): PlayerState | null {
  let best: PlayerState | null = null;
  for (const p of state.players) {
    if (!p.alive || p.id === playerId) continue;
    if (!best || p.cash > best.cash) best = p;
  }
  return best;
}

// 恶人谷 fine and stun, unless protected
export function resolveVillain(state: GameState, player: PlayerState, events: GameEvent[]): void {
  if (hasJiuYang(player)) {
    emit(state, events, "jiuyang", "九阳护体挡住了恶人谷。", { playerId: player.id, tile: 7 });
    return;
  }
  if (consumeArmor(player)) {
    emit(state, events, "armor_block", "软猬甲挡住了恶人谷。", { playerId: player.id, itemId: "soft_armor" });
    return;
  }
  let fine = 1200;
  if (player.heroId === "huangrong") fine = silver(fine * 1.2);
  player.expression = "shocked";
  player.banter = "恶人谷好凶！";
  emit(state, events, "villain", player.name + " 误入恶人谷，失去 " + fine + " 两并眩晕。", { playerId: player.id, amount: -fine, tile: 7 });
  chargeCashOnly(player, fine);
  player.stunned += 1;
}

// 黑店 robs cash and an item, unless protected
export function resolveBlackShop(state: GameState, player: PlayerState, events: GameEvent[]): void {
  if (hasJiuYang(player)) {
    emit(state, events, "jiuyang", "九阳护体识破了黑店。", { playerId: player.id, tile: 19 });
    return;
  }
  if (consumeArmor(player)) {
    emit(state, events, "armor_block", "软猬甲挡住了黑店。", { playerId: player.id, itemId: "soft_armor" });
    return;
  }
  player.expression = "shocked";
  if (player.items.length > 0) {
    let fine = 800;
    if (player.heroId === "huangrong") fine = silver(fine * 1.2);
    const idx = nextInt(state, 0, player.items.length - 1);
    const lost = player.items.splice(idx, 1)[0]!;
    chargeCashOnly(player, fine);
    emit(state, events, "blackshop", player.name + " 遭黑店，失去 " + fine + " 两和一件道具。", {
      playerId: player.id,
      amount: -fine,
      itemId: lost,
      tile: 19,
    });
  } else {
    let fine = 1200;
    if (player.heroId === "huangrong") fine = silver(fine * 1.2);
    chargeCashOnly(player, fine);
    emit(state, events, "blackshop", player.name + " 遭黑店，失去 " + fine + " 两。", { playerId: player.id, amount: -fine, tile: 19 });
  }
}

// Traps and shops take pocket cash only; banked silver stays safe
export function chargeCashOnly(player: PlayerState, amount: number): void {
  const take = Math.min(Math.max(0, player.cash), Math.max(0, silver(amount)));
  player.cash -= take;
}

// Consume one 软猬甲 if the player is holding it
export function consumeArmor(player: PlayerState): boolean {
  const idx = player.items.indexOf("soft_armor");
  if (idx < 0) return false;
  player.items.splice(idx, 1);
  return true;
}

// Poison trap sprung by a rival
export function springPoison(state: GameState, player: PlayerState, events: GameEvent[]): void {
  const tile = state.tiles[player.position]!;
  if (tile.poisonOwner === null || tile.poisonOwner === player.id) return;
  const ownerId = tile.poisonOwner;
  tile.poisonOwner = null;
  if (hasJiuYang(player)) {
    emit(state, events, "jiuyang", "九阳护体化解了五毒散。", { playerId: player.id });
    return;
  }
  if (consumeArmor(player)) {
    emit(state, events, "armor_block", "软猬甲挡住了五毒散。", { playerId: player.id, itemId: "soft_armor" });
    return;
  }
  const dmg = attackDamage(player, 1400);
  chargeCashOnly(player, dmg);
  player.stunned += attackStunSafe(player);
  player.expression = "dizzy";
  emit(state, events, "poison_trap", player.name + " 踩中五毒散，失去 " + dmg + " 两。", {
    playerId: player.id,
    amount: -dmg,
    tile: player.position,
  });
  void ownerId;
}

// Stun turns from a poison trap
function attackStunSafe(player: PlayerState): number {
  return player.heroId === "weixiaobao" ? 2 : 1;
}

// Tick iron-shirt protection at the start of a round is handled per owner turn
export function tickIronShirts(state: GameState, playerId: number): void {
  for (const tile of state.tiles) {
    if (tile.ironOwner === playerId && tile.ironTurns > 0) {
      tile.ironTurns -= 1;
      if (tile.ironTurns <= 0) tile.ironOwner = null;
    }
  }
}
