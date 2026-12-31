// 襄阳 street map: four avenues crossing three streets, with a plot of land beside every shopfront tile.
// Positions are ground coordinates, seen from any side by the turning camera.
import type { DistrictId, MapNode, NodeKind } from "./mapV2.ts";

export const V5_UNIT = 120;
const ORIGIN = { x: 300, y: 330 };
export const V5_WIDTH = 2360;
export const V5_HEIGHT = 1760;

// Street grid in tile units
export const V5_COLS = [0, 4, 9, 13] as const;
export const V5_ROWS = [0, 4, 9] as const;
export const LOT_OFFSET = 0.97;
export const LOT_SIZE = 0.84;

export const V5_DISTRICT_NAMES: Record<DistrictId, string> = {
  A: "朱雀大街",
  B: "码头街",
  C: "柳堤巷",
  D: "玄武大街",
  E: "书院街",
  F: "钟楼西市",
  G: "钟楼东市",
  H: "校场街",
  I: "青龙巷",
  J: "御前街",
};

export const V5_DISTRICT_COLOR: Record<DistrictId, string> = {
  A: "#C98B4B",
  B: "#4FA3C7",
  C: "#7DB356",
  D: "#8E7CC3",
  E: "#E58FB0",
  F: "#E2A13A",
  G: "#D9694F",
  H: "#5B8C85",
  I: "#3FB6A8",
  J: "#C94F7C",
};

type StreetTile = [name: string, type: NodeKind, district?: DistrictId, price?: number];

// Tiles between crossings, west to east and north to south
const ROW_TILES: StreetTile[][][] = [
  [
    [["城北驿站", "property", "D", 420], ["玄武客舍", "property", "D", 440], ["北市药铺", "property", "D", 460]],
    [["翰墨斋", "property", "E", 480], ["北街百宝阁", "shop"], ["琴坊", "property", "E", 500], ["藏书楼", "property", "E", 520]],
    [["墨香居", "property", "E", 540], ["城隍暗巷", "trap"], ["御前茶楼", "property", "J", 680]],
  ],
  [
    [["柳堤人家", "property", "C", 340], ["柳堤百宝阁", "shop"], ["荷风小筑", "property", "C", 360]],
    [["钟楼绸庄", "property", "F", 560], ["钟楼银铺", "property", "F", 580], ["说书馆", "property", "F", 600], ["梨园戏台", "minigame"]],
    [["东市珠宝行", "property", "G", 620], ["东市香料行", "property", "G", 640], ["东市瓷器行", "property", "G", 660]],
  ],
  [
    [["南门米铺", "property", "A", 220], ["市集布庄", "property", "A", 230], ["铁匠铺", "property", "A", 240]],
    [["骡马市", "property", "A", 250], ["襄阳南门", "start"], ["南市百宝阁", "shop"], ["镖局", "property", "H", 400]],
    [["兵器铺", "property", "H", 420], ["窄巷绊马索", "trap"], ["练兵场", "property", "H", 440]],
  ],
];
const COL_TILES: StreetTile[][][] = [
  [
    [["渔行", "property", "B", 300], ["码头钱庄", "bank"], ["船坞", "property", "B", 320]],
    [["盐仓", "property", "B", 280], ["江湖擂台", "minigame"], ["江岸货栈", "property", "B", 290], ["断桥落石", "trap"]],
  ],
  [
    [["湖心亭", "heaven_gate"], ["仙人坛", "shrine"], ["九曲桥畔", "minigame"]],
    [["垂柳酒家", "property", "C", 350], ["书画舫", "property", "C", 370], ["暗香茶舍", "trap"], ["清风棋院", "property", "C", 380]],
  ],
  [
    [["御笔坊", "property", "J", 700], ["大宋钱庄", "bank"], ["绣楼", "property", "J", 720]],
    [["箭楼", "property", "H", 460], ["校场百宝阁", "shop"], ["演武厅", "property", "H", 480], ["土地庙", "shrine"]],
  ],
  [
    [["金銮别院", "property", "J", 740], ["青龙药庐", "property", "I", 600], ["青龙钱庄", "bank"]],
    [["青龙剑阁", "property", "I", 620], ["青龙茶庄", "property", "I", 640], ["桃花坞", "property", "I", 660], ["观音庙", "shrine"]],
  ],
];
const CORNERS: Record<string, StreetTile> = {
  "0,0": ["北斗岗哨", "crossroads"],
  "3,0": ["东北角楼", "crossroads"],
  "0,2": ["襄阳大牢", "jail"],
  "3,2": ["东南角楼", "crossroads"],
  "1,0": ["玄武路口", "crossroads"],
  "2,0": ["书院路口", "crossroads"],
  "0,1": ["码头路口", "crossroads"],
  "1,1": ["钟楼西路口", "crossroads"],
  "2,1": ["钟楼东路口", "crossroads"],
  "3,1": ["青龙路口", "crossroads"],
  "1,2": ["朱雀路口", "crossroads"],
  "2,2": ["校场路口", "crossroads"],
};

export interface V5Stop {
  id: string;
  name: string;
  type: NodeKind;
  gx: number;
  gy: number;
  // Unit direction from the tile to its plot, or null at a crossing
  lot: { x: number; y: number } | null;
  district?: DistrictId;
  price?: number;
}

// Which side of the street a tile's plot lies on, chosen so no two plots share ground
function lotSide(axis: "row" | "col", line: number, span: number): { x: number; y: number } {
  if (axis === "row") {
    if (line === 0) return { x: 0, y: -1 };
    if (line === 2) return { x: 0, y: 1 };
    return span === 1 ? { x: 0, y: 1 } : { x: 0, y: -1 };
  }
  if (line === 0) return { x: -1, y: 0 };
  if (line === 3) return { x: 1, y: 0 };
  if (line === 1) return { x: -1, y: 0 };
  return span === 0 ? { x: -1, y: 0 } : { x: 1, y: 0 };
}

const stops: V5Stop[] = [];
const links: Array<[string, string]> = [];

// Lay every crossing first, then thread the street tiles between them
function layStreets(): void {
  let serial = 0;
  const at = new Map<string, string>();
  const add = (gx: number, gy: number, tile: StreetTile, lot: V5Stop["lot"]): string => {
    const id = "T" + serial++;
    stops.push({ id, name: tile[0], type: tile[1], gx, gy, lot, district: tile[2], price: tile[3] });
    at.set(gx + "," + gy, id);
    return id;
  };
  V5_ROWS.forEach((gy, r) => V5_COLS.forEach((gx, c) => add(gx, gy, CORNERS[c + "," + r]!, null)));
  V5_ROWS.forEach((gy, r) => {
    for (let c = 0; c < V5_COLS.length - 1; c++) {
      let last = at.get(V5_COLS[c]! + "," + gy)!;
      ROW_TILES[r]![c]!.forEach((tile, i) => {
        const id = add(V5_COLS[c]! + 1 + i, gy, tile, lotSide("row", r, c));
        links.push([last, id]);
        last = id;
      });
      links.push([last, at.get(V5_COLS[c + 1]! + "," + gy)!]);
    }
  });
  V5_COLS.forEach((gx, c) => {
    for (let r = 0; r < V5_ROWS.length - 1; r++) {
      let last = at.get(gx + "," + V5_ROWS[r]!)!;
      COL_TILES[c]![r]!.forEach((tile, i) => {
        // The lake causeway has water on both sides, so its stops stand on the bridge itself
        const id = add(gx, V5_ROWS[r]! + 1 + i, tile, c === 1 && r === 0 ? null : lotSide("col", c, r));
        links.push([last, id]);
        last = id;
      });
      links.push([last, at.get(gx + "," + V5_ROWS[r + 1]!)!]);
    }
  });
}
layStreets();

// 恶人谷 winds through the rocks to the south-east, 侠客岛 sits offshore to the north-east
const SIDE_POINTS: Record<string, { gx: number; gy: number }> = {
  E0: { gx: 15.35, gy: 5.2 },
  E1: { gx: 16.25, gy: 5.8 },
  E2: { gx: 15.45, gy: 6.6 },
  E3: { gx: 16.3, gy: 7.4 },
  E4: { gx: 15.45, gy: 8.2 },
  E5: { gx: 16.25, gy: 9.0 },
  H0: { gx: 15.4, gy: -0.9 },
  H1: { gx: 16.35, gy: -0.45 },
  H2: { gx: 16.3, gy: 0.6 },
  H3: { gx: 15.35, gy: 0.95 },
};

// Tile units to ground coordinates
export function v5Ground(gx: number, gy: number): { x: number; y: number } {
  return { x: ORIGIN.x + gx * V5_UNIT, y: ORIGIN.y + gy * V5_UNIT };
}

const STOP_BY_ID = new Map(stops.map((stop) => [stop.id, stop]));

export function v5Stops(): V5Stop[] {
  return stops;
}

export function v5Links(): Array<[string, string]> {
  return links;
}

// Ground position of a street tile or a side-zone tile
export function v5WorldPoint(nodeId: string): { x: number; y: number } | null {
  const stop = STOP_BY_ID.get(nodeId);
  if (stop) return v5Ground(stop.gx, stop.gy);
  const side = SIDE_POINTS[nodeId];
  return side ? v5Ground(side.gx, side.gy) : null;
}

// Centre of the plot beside a tile
export function v5PlotAnchor(nodeId: string): { x: number; y: number } | null {
  const stop = STOP_BY_ID.get(nodeId);
  if (!stop?.lot) return null;
  return v5Ground(stop.gx + stop.lot.x * LOT_OFFSET, stop.gy + stop.lot.y * LOT_OFFSET);
}

// Direction a plot's front door faces: back toward its street
export function v5LotFacing(nodeId: string): { x: number; y: number } | null {
  const lot = STOP_BY_ID.get(nodeId)?.lot;
  return lot ? { x: -lot.x, y: -lot.y } : null;
}

// Live graph for a match on the street map, with the two side zones attached
export function buildV5Map(sides: MapNode[]): MapNode[] {
  const neighbors = new Map<string, string[]>(stops.map((stop) => [stop.id, []]));
  for (const [a, b] of links) {
    neighbors.get(a)!.push(b);
    neighbors.get(b)!.push(a);
  }
  const main: MapNode[] = stops.map((stop) => {
    const pos = v5Ground(stop.gx, stop.gy);
    return {
      id: stop.id,
      name: stop.name,
      type: stop.type,
      zone: "main",
      x: (pos.x / V5_WIDTH) * 100,
      y: (pos.y / V5_HEIGHT) * 100,
      neighbors: neighbors.get(stop.id)!,
      district: stop.district,
      basePrice: stop.price,
    };
  });
  return [...main, ...sides.map((node) => ({ ...node, neighbors: node.neighbors.slice() }))];
}
