import paintedNodes from "../data/xiangyang-v3-nodes.json";

export const WORLD_W = 1280;
export const WORLD_H = 720;
export const MAP_ZOOM = 1.2;

interface PaintedNode {
  id: number;
  x: number;
  y: number;
  plotAnchor?: number[];
}

const MAIN_LOOP = paintedNodes.mainLoop as PaintedNode[];
const WEST_BRANCH = paintedNodes.westMarketBranch as Array<{ x: number; y: number }>;

const OWNER_ROOF = ["#E8453C", "#2E86DE", "#27AE60", "#F4B400"] as const;

// Circuit nodes sit on the painted golden loop; inner nodes sit on nearby street stones
const MAIN_TILE: Record<string, number> = {
  M0: 0,
  M1: 1,
  M2: 3,
  M3: 5,
  M4: 6,
  M5: 7,
  M6: 9,
  M7: 11,
  M8: 13,
  M9: 14,
  M10: 15,
  M11: 16,
  M12: 17,
  M13: 18,
  M14: 19,
  M15: 32,
  M16: 35,
};

const INNER_POINT: Record<string, { x: number; y: number }> = {
  M17: { x: 679, y: 319 },
  M18: { x: 599, y: 275 },
  M19: { x: 582, y: 244 },
  M20: { x: 704, y: 272 },
  M21: { x: 801, y: 386 },
  M22: { x: 633, y: 282 },
  M23: { x: 543, y: 414 },
  M24: { x: 431, y: 272 },
  M25: { x: 545, y: 179 },
};

const HEAVEN_TILE = [22, 23, 24, 25];

// Clamp a number into an inclusive range
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// Painted stepping-tile coordinate for a mainLoop index
function loopNode(id: number): PaintedNode {
  const node = MAIN_LOOP.find((entry) => entry.id === id);
  if (!node) throw new Error("missing painted node " + id);
  return node;
}

// Game node id mapped onto the hand-painted 襄阳 stepping tiles
function paintedPoint(nodeId: string): { x: number; y: number } {
  const tile = MAIN_TILE[nodeId];
  if (tile !== undefined) {
    const node = loopNode(tile);
    return { x: node.x, y: node.y };
  }
  const inner = INNER_POINT[nodeId];
  if (inner) return { x: inner.x, y: inner.y };
  if (nodeId.startsWith("E")) {
    const point = WEST_BRANCH[Number(nodeId.slice(1))] ?? WEST_BRANCH[0]!;
    return { x: point.x, y: point.y };
  }
  if (nodeId.startsWith("H")) {
    const node = loopNode(HEAVEN_TILE[Number(nodeId.slice(1))] ?? 22);
    return { x: node.x, y: node.y };
  }
  return { x: loopNode(0).x, y: loopNode(0).y };
}

// World pixel on the painted golden stepping tile for a graph node
export function nodeWorld(nodeId: string): { x: number; y: number } {
  return paintedPoint(nodeId);
}

// Building banner anchor from the painted map, or a spot beside the tile
export function plotAnchorWorld(nodeId: string): { x: number; y: number } {
  const tile = MAIN_TILE[nodeId];
  if (tile !== undefined) {
    const node = loopNode(tile);
    if (node.plotAnchor) return { x: node.plotAnchor[0]!, y: node.plotAnchor[1]! };
  }
  const pos = paintedPoint(nodeId);
  return { x: pos.x + 28, y: pos.y - 18 };
}

// True when this node is an inner street stone rather than a painted loop tile
export function isInnerStreet(nodeId: string): boolean {
  return INNER_POINT[nodeId] !== undefined;
}

// Public URL of the approved 襄阳古镇 painting
export function xiangyangMapUrl(): string {
  return "/assets/maps/xiangyang-map-v3-concept.webp";
}

// Roof color for an owner seat, or warm terracotta when the lot is empty
export function roofColor(owner: number | null): string {
  if (owner === null || owner < 0) return "#E07A3A";
  return OWNER_ROOF[owner] ?? "#E07A3A";
}
