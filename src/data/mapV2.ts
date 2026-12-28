// 36-node 《襄阳江湖镇》 graph for the v2 branching board.

export type ZoneId = "main" | "unlucky" | "heaven";

export type NodeKind =
  | "start"
  | "property"
  | "shop"
  | "trap"
  | "minigame"
  | "shrine"
  | "bank"
  | "heaven_gate"
  | "unlucky"
  | "heaven";

export type DistrictId = "A" | "B" | "C" | "D";

export interface MapNode {
  id: string;
  name: string;
  type: NodeKind;
  zone: ZoneId;
  x: number;
  y: number;
  neighbors: string[];
  district?: DistrictId;
  basePrice?: number;
}

export const DISTRICT_NAMES: Record<DistrictId, string> = {
  A: "襄阳城",
  B: "桃花岛",
  C: "华山终南",
  D: "光明绝巅",
};

export const BUILDING_NAMES = ["空地基", "客栈", "武馆", "钱庄分号", "宗师总舵", "英雄金像"] as const;

export const DISTRICT_COLOR: Record<DistrictId, string> = {
  A: "#3FA37A",
  B: "#E38BB5",
  C: "#3B7DD8",
  D: "#F2B830",
};

// Main town, 恶人谷 crawl, and 侠客岛 comeback nodes
export const MAP_V2: MapNode[] = [
  { id: "M0", name: "襄阳城门", type: "start", zone: "main", x: 14, y: 78, neighbors: ["M1", "M16", "M23"] },
  { id: "M1", name: "郭府小院", type: "property", zone: "main", x: 28, y: 82, neighbors: ["M0", "M2"], district: "A", basePrice: 220 },
  { id: "M2", name: "醉仙楼", type: "property", zone: "main", x: 42, y: 84, neighbors: ["M1", "M3"], district: "A", basePrice: 260 },
  { id: "M3", name: "南街岔口·百宝阁", type: "shop", zone: "main", x: 56, y: 82, neighbors: ["M2", "M4", "M24"] },
  { id: "M4", name: "襄阳铁匠铺", type: "property", zone: "main", x: 70, y: 82, neighbors: ["M3", "M5"], district: "A", basePrice: 300 },
  { id: "M5", name: "城南镖局", type: "property", zone: "main", x: 84, y: 76, neighbors: ["M4", "M6"], district: "A", basePrice: 340 },
  { id: "M6", name: "江湖陷阱·黑店", type: "trap", zone: "main", x: 88, y: 62, neighbors: ["M5", "M7"] },
  { id: "M7", name: "桃花林", type: "property", zone: "main", x: 86, y: 48, neighbors: ["M6", "M8", "M25"], district: "B", basePrice: 380 },
  { id: "M8", name: "积翠亭", type: "property", zone: "main", x: 86, y: 32, neighbors: ["M7", "M9"], district: "B", basePrice: 420 },
  { id: "M9", name: "比武场", type: "minigame", zone: "main", x: 80, y: 18, neighbors: ["M8", "M10"] },
  { id: "M10", name: "试剑亭", type: "property", zone: "main", x: 66, y: 14, neighbors: ["M9", "M11"], district: "B", basePrice: 460 },
  { id: "M11", name: "仙人圈·华山坛", type: "shrine", zone: "main", x: 52, y: 14, neighbors: ["M10", "M12", "M20", "M22"] },
  { id: "M12", name: "思过崖", type: "property", zone: "main", x: 38, y: 16, neighbors: ["M11", "M13"], district: "C", basePrice: 500 },
  { id: "M13", name: "重阳宫", type: "property", zone: "main", x: 24, y: 18, neighbors: ["M12", "M14"], district: "C", basePrice: 540 },
  { id: "M14", name: "大宋钱庄", type: "bank", zone: "main", x: 12, y: 28, neighbors: ["M13", "M15", "M21"] },
  { id: "M15", name: "古墓石室", type: "property", zone: "main", x: 12, y: 44, neighbors: ["M14", "M16"], district: "C", basePrice: 580 },
  { id: "M16", name: "江湖陷阱·断肠崖", type: "trap", zone: "main", x: 12, y: 60, neighbors: ["M15", "M0", "M23"] },
  { id: "M17", name: "绿柳山庄", type: "property", zone: "main", x: 32, y: 48, neighbors: ["M21", "M18"], district: "D", basePrice: 640 },
  { id: "M18", name: "中央广场·仙人圈", type: "shrine", zone: "main", x: 50, y: 48, neighbors: ["M17", "M19", "M24", "M22"] },
  { id: "M19", name: "光明顶大殿", type: "property", zone: "main", x: 68, y: 48, neighbors: ["M18", "M25"], district: "D", basePrice: 720 },
  { id: "M20", name: "「仙」字隐士碑", type: "heaven_gate", zone: "main", x: 52, y: 5, neighbors: ["M11"] },
  { id: "M21", name: "西市百宝阁", type: "shop", zone: "main", x: 22, y: 38, neighbors: ["M14", "M17"] },
  { id: "M22", name: "比武招亲台", type: "minigame", zone: "main", x: 50, y: 31, neighbors: ["M18", "M11"] },
  { id: "M23", name: "紫禁之巅", type: "property", zone: "main", x: 14, y: 70, neighbors: ["M0", "M16"], district: "D", basePrice: 800 },
  { id: "M24", name: "十字街·侠义堂", type: "property", zone: "main", x: 53, y: 66, neighbors: ["M3", "M18"], district: "D", basePrice: 680 },
  { id: "M25", name: "东街钱庄分号", type: "bank", zone: "main", x: 78, y: 48, neighbors: ["M7", "M19"] },
  { id: "E0", name: "恶人谷口", type: "unlucky", zone: "unlucky", x: 87.5, y: 82.5, neighbors: ["E1"] },
  { id: "E1", name: "断魂桥", type: "unlucky", zone: "unlucky", x: 93.5, y: 81.5, neighbors: ["E2"] },
  { id: "E2", name: "岳老三山洞", type: "unlucky", zone: "unlucky", x: 96.0, y: 87.5, neighbors: ["E3"] },
  { id: "E3", name: "叶二娘暗巷", type: "unlucky", zone: "unlucky", x: 93.0, y: 93.5, neighbors: ["E4"] },
  { id: "E4", name: "云中鹤陷阱", type: "unlucky", zone: "unlucky", x: 87.5, y: 93.5, neighbors: ["E5"] },
  { id: "E5", name: "谷口逃生道", type: "unlucky", zone: "unlucky", x: 86.0, y: 88.0, neighbors: [] },
  { id: "H0", name: "腊八粥宴", type: "heaven", zone: "heaven", x: 89.0, y: 5.0, neighbors: ["H1"] },
  { id: "H1", name: "太玄经石壁", type: "heaven", zone: "heaven", x: 94.5, y: 4.5, neighbors: ["H2"] },
  { id: "H2", name: "侠客宝库", type: "heaven", zone: "heaven", x: 95.0, y: 11.0, neighbors: ["H3"] },
  { id: "H3", name: "仙鹤送归", type: "heaven", zone: "heaven", x: 89.5, y: 12.0, neighbors: [] },
];

const BY_ID = new Map(MAP_V2.map((node) => [node.id, node]));

// Lookup a map node by id
export function nodeById(id: string): MapNode {
  const node = BY_ID.get(id);
  if (!node) throw new Error("unknown node " + id);
  return node;
}

// Main-zone node ids in table order
export function mainNodeIds(): string[] {
  return MAP_V2.filter((node) => node.zone === "main").map((node) => node.id);
}

// Property node ids for a district
export function districtNodes(district: DistrictId): string[] {
  return MAP_V2.filter((node) => node.district === district).map((node) => node.id);
}

export const UNLUCKY_FINES: Record<string, number> = {
  E0: 100,
  E1: 200,
  E2: 250,
  E3: 200,
  E4: 300,
  E5: 0,
};
