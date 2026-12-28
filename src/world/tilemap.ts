import { MAP_V2, nodeById, type MapNode } from "../data/mapV2.ts";

export const TILE_SIZE = 96;
export const GRID_COLS = 24;
export const GRID_ROWS = 16;
export const WORLD_W = GRID_COLS * TILE_SIZE;
export const WORLD_H = GRID_ROWS * TILE_SIZE;

export type TileKind = "grass" | "cobble" | "gold" | "courtyard" | "lot" | "valley" | "heaven";

export interface Cell {
  c: number;
  r: number;
}

export interface HouseLot {
  nodeId: string;
  c: number;
  r: number;
}

// Graph node seats on the 24×16 襄阳大街 grid
export const NODE_CELL: Record<string, Cell> = {
  M0: { c: 3, r: 12 },
  M1: { c: 5, r: 12 },
  M2: { c: 7, r: 12 },
  M3: { c: 9, r: 12 },
  M4: { c: 11, r: 12 },
  M5: { c: 13, r: 12 },
  M6: { c: 16, r: 11 },
  M7: { c: 19, r: 10 },
  M8: { c: 21, r: 8 },
  M9: { c: 21, r: 5 },
  M10: { c: 19, r: 3 },
  M11: { c: 16, r: 3 },
  M12: { c: 13, r: 3 },
  M13: { c: 10, r: 3 },
  M14: { c: 7, r: 4 },
  M15: { c: 5, r: 6 },
  M16: { c: 3, r: 8 },
  M17: { c: 9, r: 8 },
  M18: { c: 12, r: 8 },
  M19: { c: 15, r: 8 },
  M20: { c: 16, r: 1 },
  M21: { c: 7, r: 7 },
  M22: { c: 14, r: 5 },
  M23: { c: 3, r: 10 },
  M24: { c: 9, r: 10 },
  M25: { c: 18, r: 8 },
  E0: { c: 18, r: 13 },
  E1: { c: 20, r: 13 },
  E2: { c: 22, r: 14 },
  E3: { c: 22, r: 15 },
  E4: { c: 20, r: 15 },
  E5: { c: 18, r: 15 },
  H0: { c: 20, r: 1 },
  H1: { c: 22, r: 1 },
  H2: { c: 22, r: 3 },
  H3: { c: 20, r: 3 },
};

export const PALETTE = {
  grassBase: "#62C34A",
  grassHighlight: "#7BD95F",
  grassShadow: "#479E36",
  flagstone: "#DDD2B8",
  flagstoneAlt: "#CFC3A6",
  flagstoneSlab: "#D5C9AE",
  flagstoneMortar: "#B3A487",
  flagstoneCurb: "#9A8A6E",
  stepTileFill: "#FFD54F",
  stepTileBorder: "#D98200",
  stepTileInk: "#2B1E17",
  stepTileCenterDot: "#FFF8D6",
  ownerRoof: ["#E8453C", "#2E86DE", "#27AE60", "#F4B400"],
} as const;

const OWNER_HOUSE = [
  "/assets/tiles/house-red-inn.webp",
  "/assets/tiles/house-blue-dojo.webp",
  "/assets/tiles/house-green-teahouse.webp",
  "/assets/tiles/house-gold-bank.webp",
] as const;

// Clamp a number into an inclusive range
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// Grid cell for a graph node
export function nodeCell(nodeId: string): Cell {
  const cell = NODE_CELL[nodeId];
  if (!cell) throw new Error("unmapped node " + nodeId);
  return cell;
}

// World pixel at the center of a graph node tile
export function nodeWorld(nodeId: string): { x: number; y: number } {
  const cell = nodeCell(nodeId);
  return { x: (cell.c + 0.5) * TILE_SIZE, y: (cell.r + 0.5) * TILE_SIZE };
}

// World pixel at the bottom-center of a cell, used as a building foot
export function cellFoot(c: number, r: number): { x: number; y: number } {
  return { x: (c + 0.5) * TILE_SIZE, y: (r + 0.92) * TILE_SIZE };
}

// Roof color for an owner seat, or warm terracotta when the lot is empty
export function roofColor(owner: number | null): string {
  if (owner === null || owner < 0) return "#E07A3A";
  return PALETTE.ownerRoof[owner] ?? "#E07A3A";
}

// Bright house sprite for a lot: owner roof first, then bank or district fallback
export function houseUrl(owner: number | null, nodeId: string): string {
  if (owner !== null && owner >= 0) return OWNER_HOUSE[owner] ?? OWNER_HOUSE[0];
  const node = nodeById(nodeId);
  if (node.type === "bank") return OWNER_HOUSE[3];
  if (node.district === "B") return OWNER_HOUSE[2];
  if (node.district === "C") return OWNER_HOUSE[1];
  if (node.district === "D") return OWNER_HOUSE[3];
  return OWNER_HOUSE[0];
}

// Cells stepped along a straight or bent street between two nodes
function streetCells(from: Cell, to: Cell): Cell[] {
  const cells: Cell[] = [];
  let c = from.c;
  let r = from.r;
  cells.push({ c, r });
  while (c !== to.c) {
    c += to.c > c ? 1 : -1;
    cells.push({ c, r });
  }
  while (r !== to.r) {
    r += to.r > r ? 1 : -1;
    cells.push({ c, r });
  }
  return cells;
}

// True when a cell sits inside the town grid
function inGrid(c: number, r: number): boolean {
  return c >= 0 && r >= 0 && c < GRID_COLS && r < GRID_ROWS;
}

const ROAD = new Set<string>();
const NODE_AT = new Map<string, string>();
const LOTS: HouseLot[] = [];
const LOT_AT = new Set<string>();

// Mark every street cell and park a house lot beside each property
function bakeTown(): void {
  for (const node of MAP_V2) {
    const cell = nodeCell(node.id);
    NODE_AT.set(cell.c + "," + cell.r, node.id);
    ROAD.add(cell.c + "," + cell.r);
    for (const next of node.neighbors) {
      if (next < node.id && node.zone === "main") continue;
      for (const step of streetCells(cell, nodeCell(next))) ROAD.add(step.c + "," + step.r);
    }
  }
  const dirs = [
    { c: 0, r: -1 },
    { c: 0, r: 1 },
    { c: -1, r: 0 },
    { c: 1, r: 0 },
    { c: -1, r: -1 },
    { c: 1, r: -1 },
  ];
  for (const node of MAP_V2) {
    if (node.type !== "property") continue;
    const cell = nodeCell(node.id);
    for (const dir of dirs) {
      const c = cell.c + dir.c;
      const r = cell.r + dir.r;
      const key = c + "," + r;
      if (!inGrid(c, r) || ROAD.has(key) || LOT_AT.has(key) || NODE_AT.has(key)) continue;
      LOTS.push({ nodeId: node.id, c, r });
      LOT_AT.add(key);
      break;
    }
  }
}

bakeTown();

// House lots baked beside buyable tiles
export function houseLots(): HouseLot[] {
  return LOTS;
}

// Lot cell for one property, if the bake found a free neighbor
export function lotFor(nodeId: string): HouseLot | null {
  return LOTS.find((lot) => lot.nodeId === nodeId) ?? null;
}

// Ground kind for one grid cell
export function tileKind(c: number, r: number): TileKind {
  const key = c + "," + r;
  const nodeId = NODE_AT.get(key);
  if (nodeId) return "gold";
  if (ROAD.has(key)) return "cobble";
  if (LOT_AT.has(key)) return "lot";
  const plaza = nodeCell("M18");
  if (Math.abs(c - plaza.c) <= 1 && Math.abs(r - plaza.r) <= 1) return "courtyard";
  if (c >= 17 && r >= 13) return "valley";
  if (c >= 19 && r <= 3) return "heaven";
  return "grass";
}

// True when a cartoon tree should stand on this grass cell
export function hasTree(c: number, r: number): boolean {
  if (tileKind(c, r) !== "grass") return false;
  return (c * 17 + r * 31) % 5 === 0;
}

// Special-tile caption drawn on the golden step
export function tileGlyph(node: MapNode): string {
  if (node.type === "bank") return "钱庄";
  if (node.type === "shop") return "商店";
  if (node.type === "shrine" || node.type === "heaven_gate" || node.type === "heaven") return "奇遇";
  if (node.type === "trap" || node.type === "unlucky") return "陷阱";
  if (node.type === "minigame") return "小游戏";
  if (node.type === "start") return "起点";
  return "";
}

// Landmark sprite path for a special node
export function landmarkUrl(nodeId: string): string | null {
  const node = nodeById(nodeId);
  if (nodeId === "M0") return "/assets/board/landmark-start-gate.webp";
  if (node.type === "bank") return "/assets/board/landmark-bank.webp";
  if (node.type === "shop") return "/assets/board/landmark-shop.webp";
  if (node.type === "shrine") return "/assets/board/landmark-shrine.webp";
  if (node.type === "trap") return "/assets/board/landmark-trap.webp";
  if (node.type === "minigame") return "/assets/board/landmark-minigame.webp";
  if (node.type === "heaven_gate") return "/assets/board/landmark-heaven-gate.webp";
  if (node.zone === "unlucky" && nodeId === "E0") return "/assets/board/landmark-evil-cave.webp";
  if (node.zone === "heaven") return "/assets/board/landmark-heaven-pavilion.webp";
  return null;
}
