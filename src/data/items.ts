import type { ItemDef, ItemId } from "../engine/types.ts";

// Twelve chaotic board-interaction 秘籍
export const ITEMS: ItemDef[] = [
  { id: "teleport", name: "缩地成寸", price: 350, sellPrice: 175, text: "传送到主地图任意一格。", needsTarget: "tile" },
  { id: "fly_cloud", name: "梯云纵", price: 250, sellPrice: 350, text: "两回合飞跃地面，免租并无视陷阱与路障。", needsTarget: "none" },
  { id: "clone_split", name: "左右互搏", price: 400, sellPrice: 200, text: "三回合分身：升级可连升两级，路过道具拾取双倍。", needsTarget: "none" },
  { id: "reverse_rent", name: "斗转星移", price: 450, sellPrice: 225, text: "两回合内踩到对手地盘，对手反过来付你过路费。", needsTarget: "none" },
  { id: "roadblock", name: "缩骨障", price: 200, sellPrice: 100, text: "在当前格放路障，下一位路过的侠客停步掉头。", needsTarget: "none" },
  { id: "time_bomb", name: "霹雳雷火弹", price: 350, sellPrice: 175, text: "贴在对手身上，三回合后引爆并炸进恶人谷。碰面可转手。", needsTarget: "rival" },
  { id: "finger_snipe", name: "弹指神通", price: 250, sellPrice: 125, text: "狙击六格内对手，击退三格并打落三百两银袋。", needsTarget: "rival" },
  { id: "sleep_spell", name: "移魂大法", price: 300, sellPrice: 150, text: "令一名对手昏睡两回合。", needsTarget: "rival" },
  { id: "control_dice", name: "控步骰", price: 250, sellPrice: 125, text: "本回合自选前进一到六步。", needsTarget: "dice" },
  { id: "equalize_cash", name: "劫富济贫令", price: 400, sellPrice: 200, text: "平分全场随身现金，钱庄存款不动。", needsTarget: "none" },
  { id: "swap_pos", name: "乾坤大挪移", price: 350, sellPrice: 175, text: "与任意对手互换位置，连恶人谷也能对调。", needsTarget: "rival" },
  { id: "demon_edict", name: "东方令箭", price: 500, sellPrice: 250, text: "强拆对手建筑两级，或半价强买脚下对手的低级地盘。", needsTarget: "rival_or_tile" },
  { id: "shrink_bone", name: "缩骨功秘籍", price: 150, sellPrice: 75, text: "关在大牢时用一次，立刻出狱。", needsTarget: "none" },
];

export const ITEM_IDS: ItemId[] = ITEMS.map((item) => item.id);

export const TOP_ITEMS: ItemId[] = ["teleport", "clone_split", "reverse_rent", "swap_pos", "demon_edict", "equalize_cash"];

export const ATTACK_ITEMS: ItemId[] = ["time_bomb", "finger_snipe", "sleep_spell", "swap_pos", "demon_edict"];

// Lookup an item definition by id
export function itemById(id: ItemId): ItemDef {
  const item = ITEMS.find((entry) => entry.id === id);
  if (!item) throw new Error("unknown item " + id);
  return item;
}
