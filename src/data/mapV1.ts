import type { TileDef } from "../engine/types.ts";

// 8×8 perimeter loop: start at bottom-left, clockwise-looking travel to the right
function ring(index: number): { col: number; row: number } {
  if (index <= 7) return { col: index, row: 7 };
  if (index <= 14) return { col: 7, row: 7 - (index - 7) };
  if (index <= 21) return { col: 7 - (index - 14), row: 0 };
  return { col: 0, row: index - 21 };
}

const RAW: Array<Omit<TileDef, "col" | "row">> = [
  { index: 0, name: "襄阳城门", kind: "start" },
  { index: 1, name: "郭府小院", kind: "property", district: "A", price: 1200 },
  { index: 2, name: "醉仙楼", kind: "property", district: "A", price: 1400 },
  { index: 3, name: "藏宝阁", kind: "shop" },
  { index: 4, name: "襄阳铁匠铺", kind: "property", district: "A", price: 1600 },
  { index: 5, name: "江湖驿站", kind: "station" },
  { index: 6, name: "城南镖局", kind: "property", district: "A", price: 1800 },
  { index: 7, name: "恶人谷", kind: "villain" },
  { index: 8, name: "桃花林", kind: "property", district: "B", price: 2000 },
  { index: 9, name: "积翠亭", kind: "property", district: "B", price: 2200 },
  { index: 10, name: "比武招亲台", kind: "minigame" },
  { index: 11, name: "试剑亭", kind: "property", district: "B", price: 2400 },
  { index: 12, name: "江湖奇遇", kind: "shrine" },
  { index: 13, name: "弹指阁", kind: "property", district: "B", price: 2600 },
  { index: 14, name: "华山奇遇坛", kind: "huashan" },
  { index: 15, name: "思过崖", kind: "property", district: "C", price: 2800 },
  { index: 16, name: "重阳宫", kind: "property", district: "C", price: 3000 },
  { index: 17, name: "藏宝阁", kind: "shop" },
  { index: 18, name: "古墓石室", kind: "property", district: "C", price: 3200 },
  { index: 19, name: "黑店", kind: "blackshop" },
  { index: 20, name: "朝阳峰", kind: "property", district: "C", price: 3400 },
  { index: 21, name: "大宋钱庄", kind: "bank" },
  { index: 22, name: "绿柳山庄", kind: "property", district: "D", price: 3600 },
  { index: 23, name: "光明顶大殿", kind: "property", district: "D", price: 4000 },
  { index: 24, name: "比武擂台", kind: "minigame" },
  { index: 25, name: "侠客岛", kind: "property", district: "D", price: 4400 },
  { index: 26, name: "江湖奇遇", kind: "shrine" },
  { index: 27, name: "紫禁之巅", kind: "property", district: "D", price: 5000 },
];

// Xiangyang jianghu map, 28 tiles
export const MAP_V1: TileDef[] = RAW.map((tile) => ({ ...tile, ...ring(tile.index) }));

export const DISTRICT_NAMES: Record<string, string> = {
  A: "襄阳城",
  B: "桃花岛",
  C: "华山终南",
  D: "光明顶·绝巅",
};

export const DISTRICT_COLORS: Record<string, string> = {
  A: "#3FA37A",
  B: "#E38BB5",
  C: "#3B7DD8",
  D: "#F2B830",
};

// Toll rate by building level 0–4
export const TOLL_RATE = [0.15, 0.35, 0.75, 1.3, 2.2];

// Upgrade cost as a fraction of base price, indexed by current level
export const UPGRADE_RATE = [0.5, 0.75, 1.0, 1.5];

export const BUILDING_NAMES = ["空地", "客栈", "武馆", "钱庄分号", "总舵"];

// Read a tile definition, wrapping the 28-tile loop
export function tileDef(index: number): TileDef {
  return MAP_V1[((index % 28) + 28) % 28]!;
}
