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
  | "heaven"
  | "jail"
  | "crossroads";

export type DistrictId = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J";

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
  E: "钱庄",
  F: "校场",
  G: "山神庙山道",
  H: "校场街",
  I: "青龙巷",
  J: "御前街",
};

export const BUILDING_NAMES = ["地契", "茅屋", "瓦房", "酒楼", "宝塔庄园"] as const;

export const DISTRICT_COLOR: Record<DistrictId, string> = {
  A: "#3FA37A",
  B: "#E38BB5",
  C: "#3B7DD8",
  D: "#F2B830",
  E: "#C9842A",
  F: "#8C47B8",
  G: "#2E7D6F",
  H: "#5B8C85",
  I: "#3FB6A8",
  J: "#C94F7C",
};

// Main town, 恶人谷 crawl, and 侠客岛 comeback nodes
export const MAP_V3: MapNode[] = [
  { id: "M0", name: "桥西十字口", type: "start", zone: "main", x: 14, y: 78, neighbors: ["M1", "M16", "M23"] },
  { id: "M1", name: "西街客栈", type: "property", zone: "main", x: 28, y: 82, neighbors: ["M0", "M2"], district: "A", basePrice: 220 },
  { id: "M2", name: "青石茶寮", type: "property", zone: "main", x: 42, y: 84, neighbors: ["M1", "M3"], district: "A", basePrice: 260 },
  { id: "M3", name: "绣楼酒肆", type: "shop", zone: "main", x: 56, y: 82, neighbors: ["M2", "M4", "M24"] },
  { id: "M4", name: "襄阳牌坊", type: "property", zone: "main", x: 70, y: 82, neighbors: ["M3", "M5"], district: "A", basePrice: 300 },
  { id: "M5", name: "北岸柳堤", type: "property", zone: "main", x: 84, y: 76, neighbors: ["M4", "M6"], district: "A", basePrice: 340 },
  { id: "M6", name: "城北石阶", type: "trap", zone: "main", x: 88, y: 62, neighbors: ["M5", "M7"] },
  { id: "M7", name: "北街蓝瓦", type: "property", zone: "main", x: 86, y: 48, neighbors: ["M6", "M8", "M25"], district: "B", basePrice: 380 },
  { id: "M8", name: "曲水茶摊", type: "property", zone: "main", x: 86, y: 32, neighbors: ["M7", "M9"], district: "B", basePrice: 420 },
  { id: "M9", name: "东岸石街", type: "minigame", zone: "main", x: 80, y: 18, neighbors: ["M8", "M10"] },
  { id: "M10", name: "武馆西门", type: "property", zone: "main", x: 66, y: 14, neighbors: ["M9", "M11"], district: "B", basePrice: 460 },
  { id: "M11", name: "襄阳武馆", type: "shrine", zone: "main", x: 52, y: 14, neighbors: ["M10", "M12", "M20", "M22"] },
  { id: "M12", name: "桥东十字口", type: "property", zone: "main", x: 38, y: 16, neighbors: ["M11", "M13"], district: "C", basePrice: 500 },
  { id: "M13", name: "石拱桥东", type: "property", zone: "main", x: 24, y: 18, neighbors: ["M12", "M14"], district: "C", basePrice: 540 },
  { id: "M14", name: "大宋银库", type: "bank", zone: "main", x: 12, y: 28, neighbors: ["M13", "M15", "M21"] },
  { id: "M15", name: "石拱桥西", type: "property", zone: "main", x: 12, y: 44, neighbors: ["M14", "M16"], district: "C", basePrice: 580 },
  { id: "M16", name: "桥西石阶", type: "trap", zone: "main", x: 12, y: 60, neighbors: ["M15", "M0", "M23"] },
  { id: "M17", name: "桥心石径", type: "property", zone: "main", x: 32, y: 48, neighbors: ["M21", "M18"], district: "D", basePrice: 640 },
  { id: "M18", name: "荷风石径", type: "shrine", zone: "main", x: 50, y: 48, neighbors: ["M17", "M19", "M24", "M22"] },
  { id: "M19", name: "桃溪北岸", type: "property", zone: "main", x: 68, y: 48, neighbors: ["M18", "M25"], district: "D", basePrice: 720 },
  { id: "M20", name: "武馆东巷", type: "heaven_gate", zone: "main", x: 52, y: 5, neighbors: ["M11"] },
  { id: "M21", name: "银库前街", type: "shop", zone: "main", x: 22, y: 38, neighbors: ["M14", "M17"] },
  { id: "M22", name: "桥西花径", type: "minigame", zone: "main", x: 50, y: 31, neighbors: ["M18", "M11"] },
  { id: "M23", name: "桥西石埠", type: "property", zone: "main", x: 14, y: 70, neighbors: ["M0", "M16"], district: "D", basePrice: 800 },
  { id: "M24", name: "牌坊西街", type: "property", zone: "main", x: 53, y: 66, neighbors: ["M3", "M18"], district: "D", basePrice: 680 },
  { id: "M25", name: "北岸桃林", type: "bank", zone: "main", x: 78, y: 48, neighbors: ["M7", "M19"] },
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

export let MAP_V2: MapNode[] = MAP_V3;

let BY_ID = new Map(MAP_V2.map((node) => [node.id, node]));

// Swap the live graph used by movement, rent, and drawing
export function replaceActiveMap(nodes: MapNode[]): void {
  MAP_V2 = nodes;
  BY_ID = new Map(nodes.map((node) => [node.id, node]));
}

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

// Opening tile of the active board
export function startNodeId(): string {
  return MAP_V2.find((node) => node.type === "start")?.id ?? "M0";
}

// Shrine the monk and 侠客岛 exit share on the active board
function shrineHomeNodeId(): string {
  const named = MAP_V2.find((node) => node.zone === "main" && node.type === "shrine" && node.name === "仙人坛");
  if (named) return named.id;
  if (MAP_V2.some((node) => node.id.startsWith("V"))) {
    return MAP_V2.find((node) => node.zone === "main" && node.type === "shrine")?.id ?? startNodeId();
  }
  return "M18";
}

// Tile the roaming monk occupies on the active board
export function saodisengNodeId(): string {
  return shrineHomeNodeId();
}

// Main tile a bounced heaven-gate visitor returns to
export function heavenBounceNodeId(fromId: string, lastNodeId: string | null): string {
  if (fromId === "M20") return "M11";
  const node = nodeById(fromId);
  if (lastNodeId && node.neighbors.includes(lastNodeId)) return lastNodeId;
  return node.neighbors[0] ?? startNodeId();
}

// Main tile 侠客岛 sends a hero back to
export function heavenExitNodeId(): string {
  return shrineHomeNodeId();
}

export const UNLUCKY_FINES: Record<string, number> = {
  E0: 100,
  E1: 200,
  E2: 250,
  E3: 200,
  E4: 300,
  E5: 0,
};
