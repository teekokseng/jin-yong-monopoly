import { itemById } from "../data/items.ts";
import { tileDef } from "../data/mapV1.ts";
import { attackDamage, attackStun, buyCost } from "./characters.ts";
import { chargeCashOnly, consumeArmor, tryGiveItem } from "./bankAndEvents.ts";
import { emit } from "./events.ts";
import type { GameEvent, GameState, ItemId, PlayerState } from "./types.ts";

export interface ItemUse {
  playerId: number;
  itemId: ItemId;
  targetPlayerId?: number;
  targetTile?: number;
  diceValue?: number;
}

// Remove one copy of an item from a player's bag
export function consumeItem(player: PlayerState, itemId: ItemId): boolean {
  const idx = player.items.indexOf(itemId);
  if (idx < 0) return false;
  player.items.splice(idx, 1);
  return true;
}

// Living rivals of a player
function rivals(state: GameState, playerId: number): PlayerState[] {
  return state.players.filter((p) => p.alive && p.id !== playerId);
}

// Execute one 秘籍 and consume it when the effect lands
export function useItem(state: GameState, use: ItemUse, events: GameEvent[]): string | null {
  const player = state.players[use.playerId];
  if (!player || !player.alive) return "侠客不在场。";
  if (player.cannotUseItems) return "本回合无法使用道具。";
  if (!player.items.includes(use.itemId)) return "没有这件道具。";
  if (use.itemId === "soft_armor") return "软猬甲会在遇袭时自动发动。";

  const def = itemById(use.itemId);
  const target = use.targetPlayerId !== undefined ? state.players[use.targetPlayerId] : undefined;

  if (def.needsTarget === "rival") {
    if (!target || !target.alive || target.id === player.id) return "请选择一名对手。";
  }
  if (def.needsTarget === "rival_or_self") {
    if (!target || !target.alive) return "请选择一名侠客。";
  }

  if (use.itemId === "control_dice") {
    const face = use.diceValue ?? 0;
    if (face < 1 || face > 6) return "控步骰只能指定 1–6。";
    consumeItem(player, use.itemId);
    player.controlArmed = face;
    emit(state, events, "item_cast", player.name + " 祭出控步骰，指定 " + face + " 点。", { playerId: player.id, itemId: use.itemId });
    return null;
  }

  if (use.itemId === "qinggong_shoes") {
    consumeItem(player, use.itemId);
    player.shoesArmed = true;
    emit(state, events, "item_cast", player.name + " 穿上轻功鞋。", { playerId: player.id, itemId: use.itemId });
    return null;
  }

  if (use.itemId === "turtle_breath") {
    consumeItem(player, use.itemId);
    target!.nextRollForced = 1;
    emit(state, events, "item_cast", player.name + " 对 " + target!.name + " 使出龟息功。", { playerId: player.id, itemId: use.itemId });
    return null;
  }

  if (use.itemId === "acupoint") {
    consumeItem(player, use.itemId);
    if (consumeArmor(target!)) {
      emit(state, events, "armor_block", target!.name + " 的软猬甲挡住了点穴。", { playerId: target!.id, itemId: "soft_armor" });
    } else {
      target!.stunned += attackStun(target!, 1);
      target!.expression = "dizzy";
      emit(state, events, "debuff_trigger", player.name + " 点中 " + target!.name + " 的穴道。", { playerId: player.id, itemId: use.itemId });
    }
    return null;
  }

  if (use.itemId === "star_absorb") {
    consumeItem(player, use.itemId);
    if (consumeArmor(target!)) {
      emit(state, events, "armor_block", target!.name + " 的软猬甲挡住了吸星大法。", { playerId: target!.id, itemId: "soft_armor" });
      return null;
    }
    const want = attackDamage(target!, 1500);
    const stolen = Math.min(want, Math.max(0, target!.cash));
    target!.cash -= stolen;
    player.cash += stolen;
    emit(state, events, "item_cast", player.name + " 吸走 " + target!.name + " " + stolen + " 两现金。", {
      playerId: player.id,
      amount: stolen,
      itemId: use.itemId,
    });
    return null;
  }

  if (use.itemId === "heaven_shift") {
    consumeItem(player, use.itemId);
    const a = player.position;
    player.position = target!.position;
    target!.position = a;
    emit(state, events, "item_cast", player.name + " 与 " + target!.name + " 乾坤大挪移换位。", { playerId: player.id, itemId: use.itemId });
    return null;
  }

  if (use.itemId === "five_poison") {
    consumeItem(player, use.itemId);
    state.tiles[player.position]!.poisonOwner = player.id;
    emit(state, events, "item_cast", player.name + " 在 " + tileDef(player.position).name + " 布下五毒散。", {
      playerId: player.id,
      tile: player.position,
      itemId: use.itemId,
    });
    return null;
  }

  if (use.itemId === "equalize_wealth") {
    consumeItem(player, use.itemId);
    const alive = state.players.filter((p) => p.alive);
    const total = alive.reduce((sum, p) => sum + p.cash, 0);
    const share = Math.floor(total / alive.length);
    let remainder = total - share * alive.length;
    for (const p of alive) {
      p.cash = share + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;
    }
    emit(state, events, "item_cast", player.name + " 祭出劫富济贫令，现金均分，钱庄不动。", { playerId: player.id, itemId: use.itemId });
    return null;
  }

  if (use.itemId === "dragon_palm") {
    const tileIndex = use.targetTile;
    if (tileIndex === undefined) return "请选择要拆的建筑。";
    const tile = state.tiles[tileIndex];
    if (!tile || tile.owner === null || tile.owner === player.id) return "只能拆对手的建筑。";
    if (tile.level <= 0) return "空地无法再拆。";
    if (tile.ironTurns > 0) return "铁布衫护住了这块地。";
    consumeItem(player, use.itemId);
    tile.level -= 1;
    emit(state, events, "item_cast", player.name + " 一掌拆低了 " + tileDef(tileIndex).name + "。", {
      playerId: player.id,
      tile: tileIndex,
      itemId: use.itemId,
    });
    return null;
  }

  if (use.itemId === "disguise_buy") {
    const tile = state.tiles[player.position]!;
    const defTile = tileDef(player.position);
    if (defTile.kind !== "property" || tile.owner === null || tile.owner === player.id) return "脚下不是对手的地。";
    if (tile.level > 2) return "只能强购 Lv0–Lv2 的地。";
    if (tile.ironTurns > 0) return "铁布衫护住了这块地。";
    const price = Math.round((defTile.price ?? 0) * 1.2);
    if (player.cash < price) return "现金不足，无法强购。";
    consumeItem(player, use.itemId);
    const owner = state.players[tile.owner]!;
    player.cash -= price;
    owner.cash += price;
    tile.owner = player.id;
    tile.invested = price;
    player.tilesBought += 1;
    emit(state, events, "item_cast", player.name + " 易容强购 " + defTile.name + "，支付 " + price + " 两。", {
      playerId: player.id,
      tile: player.position,
      amount: -price,
      itemId: use.itemId,
    });
    return null;
  }

  if (use.itemId === "jade_honey") {
    consumeItem(player, use.itemId);
    player.poisonTurns = 0;
    player.stunned = 0;
    player.cannotUseItems = false;
    player.hungryPenalty = false;
    player.nextRollForced = null;
    player.cash += 800;
    emit(state, events, "item_cast", player.name + " 服下玉蜂浆，状态全清并获得 800 两。", {
      playerId: player.id,
      amount: 800,
      itemId: use.itemId,
    });
    return null;
  }

  if (use.itemId === "dog_beating") {
    consumeItem(player, use.itemId);
    player.rentImmuneTurns = 2;
    emit(state, events, "item_cast", player.name + " 亮出打狗免租令。", { playerId: player.id, itemId: use.itemId });
    return null;
  }

  if (use.itemId === "iron_shirt") {
    const tileIndex = use.targetTile ?? player.position;
    const tile = state.tiles[tileIndex];
    if (!tile || tile.owner !== player.id) return "只能保护自己的地。";
    consumeItem(player, use.itemId);
    tile.ironTurns = 3;
    tile.ironOwner = player.id;
    emit(state, events, "item_cast", player.name + " 给 " + tileDef(tileIndex).name + " 贴上铁布衫地契。", {
      playerId: player.id,
      tile: tileIndex,
      itemId: use.itemId,
    });
    return null;
  }

  if (use.itemId === "alliance_token") {
    consumeItem(player, use.itemId);
    let got = 0;
    for (const rival of rivals(state, player.id)) {
      const pay = Math.min(600, Math.max(0, rival.cash));
      rival.cash -= pay;
      player.cash += pay;
      got += pay;
    }
    emit(state, events, "item_cast", player.name + " 号令武林，收到 " + got + " 两。", {
      playerId: player.id,
      amount: got,
      itemId: use.itemId,
    });
    return null;
  }

  return "这件道具尚未写成招式。";
}

// Toll block from 打狗免租令 or 软猬甲. Returns true if the toll is cancelled.
export function blockToll(player: PlayerState, events: GameEvent[], state: GameState): boolean {
  if (player.rentImmuneTurns > 0) {
    emit(state, events, "rent_immune", player.name + " 持打狗免租令，免付过路费。", { playerId: player.id });
    return true;
  }
  if (consumeArmor(player)) {
    emit(state, events, "armor_block", player.name + " 的软猬甲挡下了过路费。", { playerId: player.id, itemId: "soft_armor" });
    return true;
  }
  return false;
}

// Give a shop item if the buyer can pay and has a free slot
export function buyShopItem(player: PlayerState, itemId: ItemId, price: number): string | null {
  if (player.cash < price) return "现金不足。";
  if (!tryGiveItem(player, itemId)) return "道具栏已满。";
  player.cash -= price;
  return null;
}

// Silence unused import if buyCost is only needed by callers
void buyCost;
void chargeCashOnly;
