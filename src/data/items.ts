import type { ItemDef, ItemId } from "../engine/types.ts";

// Fifteen 秘籍 / 奇物 items
export const ITEMS: ItemDef[] = [
  { id: "control_dice", name: "控步骰", price: 800, text: "指定下一次掷出 1–6 点。", needsTarget: "dice" },
  { id: "qinggong_shoes", name: "轻功鞋", price: 700, text: "下一次改掷两枚骰子（2–12）。", needsTarget: "none" },
  { id: "turtle_breath", name: "龟息功", price: 600, text: "指定自己或对手，下次强制掷出 1。", needsTarget: "rival_or_self" },
  { id: "acupoint", name: "葵花点穴手", price: 900, text: "令一名对手眩晕 1 回合。", needsTarget: "rival" },
  { id: "soft_armor", name: "护身软猬甲", price: 800, text: "被动护盾，挡下一次过路费或攻击/陷阱后消耗。", needsTarget: "none" },
  { id: "star_absorb", name: "吸星大法", price: 1200, text: "吸取对手 1,500 两现金（钱庄存款不动）。", needsTarget: "rival" },
  { id: "heaven_shift", name: "乾坤大挪移", price: 1400, text: "与一名对手交换棋盘位置。", needsTarget: "rival" },
  { id: "five_poison", name: "五毒散", price: 900, text: "在当前格布下毒阵，下一名踏入的对手失去 1,400 两并眩晕。", needsTarget: "none" },
  { id: "equalize_wealth", name: "劫富济贫令", price: 1600, text: "均分所有存活侠客的现金，钱庄存款不受影响。", needsTarget: "none" },
  { id: "dragon_palm", name: "降龙十八掌", price: 1500, text: "将任意对手建筑降低 1 级。", needsTarget: "tile" },
  { id: "disguise_buy", name: "易容购地帖", price: 1800, text: "以 1.2 倍原价强购脚下对手的 Lv0–Lv2 地产。", needsTarget: "none" },
  { id: "jade_honey", name: "玉蜂浆", price: 600, text: "清除全部负面状态，并获得 800 两。", needsTarget: "none" },
  { id: "dog_beating", name: "打狗免租令", price: 1000, text: "接下来 2 回合免疫对手过路费。", needsTarget: "none" },
  { id: "iron_shirt", name: "铁布衫地契", price: 900, text: "保护自己的一块地 3 回合，免疫降级/强购，过路费 +30%。", needsTarget: "own_tile" },
  { id: "alliance_token", name: "武林盟主令", price: 2000, text: "向每位其他存活侠客收取 600 两。", needsTarget: "none" },
];

// Lookup an item definition by id
export function itemById(id: ItemId): ItemDef {
  const item = ITEMS.find((it) => it.id === id);
  if (!item) throw new Error("unknown item " + id);
  return item;
}

export const ITEM_IDS: ItemId[] = ITEMS.map((it) => it.id);
