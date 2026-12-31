import paintedNodes from "../data/xiangyang-v3-nodes.json" with { type: "json" };
import { v4PlotAnchor, v4WorldPoint } from "../data/boardGraph.ts";
import { v5PlotAnchor, v5WorldPoint } from "../data/boardV5.ts";
import { inlineOwnerFlagUrl } from "../inlineAssets.ts";

export let WORLD_W = 1280;
export let WORLD_H = 720;
export const MAP_ZOOM = 1.45;

let boardView: "v3" | "v4" | "v5" = "v3";

// Point drawing and the camera at the painted v3 town or the v4 board
export function setBoardView(id: "v3" | "v4" | "v5", width: number, height: number): void {
  boardView = id;
  WORLD_W = width;
  WORLD_H = height;
}

interface PaintedNode {
  id: number;
  x: number;
  y: number;
  label?: string;
  plotAnchor?: number[];
}

const MAIN_LOOP = paintedNodes.mainLoop as PaintedNode[];
const EAST_BRANCH = paintedNodes.eastMarketBranch as PaintedNode[];
const WEST_BRANCH = paintedNodes.westMarketBranch as PaintedNode[];
const ALL_TILES = [...MAIN_LOOP, ...EAST_BRANCH, ...WEST_BRANCH];

const OWNER_ROOF = ["#E8453C", "#2E86DE", "#27AE60", "#F4B400"] as const;

// Circuit nodes sit on the verified snapped golden loop
const MAIN_TILE: Record<string, number> = {
  M0: 0,
  M1: 1,
  M2: 2,
  M3: 3,
  M4: 5,
  M5: 6,
  M6: 8,
  M7: 9,
  M8: 10,
  M9: 12,
  M10: 13,
  M11: 14,
  M12: 16,
  M13: 17,
  M14: 18,
  M15: 19,
  M16: 20,
};

// JSON tiles that land off the golden road are nudged onto the nearest stone
const ROAD_SNAP: Record<string, { x: number; y: number }> = {
  M7: { x: 557, y: 103 },
};

// Inner graph nodes stand on nearby street stones, never in the arch or willows
const INNER_POINT: Record<string, { x: number; y: number }> = {
  M17: { x: 698, y: 357 },
  M18: { x: 592, y: 391 },
  M19: { x: 596, y: 231 },
  M20: { x: 698, y: 247 },
  M21: { x: 746, y: 348 },
  M22: { x: 702, y: 292 },
  M23: { x: 536, y: 404 },
  M24: { x: 442, y: 330 },
  M25: { x: 564, y: 174 },
};

const HEAVEN_POINT = [
  { x: 962, y: 428 },
  { x: 1024, y: 466 },
  { x: 1012, y: 516 },
  { x: 986, y: 562 },
];

const VALLEY_POINT = [
  { x: 480, y: 476 },
  { x: 430, y: 508 },
  { x: 376, y: 542 },
  { x: 322, y: 574 },
  { x: 286, y: 604 },
  { x: 248, y: 636 },
];

// Clamp a number into an inclusive range
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// Painted stepping-tile coordinate for a snapped node id
function loopNode(id: number): PaintedNode {
  const node = ALL_TILES.find((entry) => entry.id === id);
  if (!node) throw new Error("missing painted node " + id);
  return node;
}

// Game node id mapped onto the hand-painted 襄阳 stepping tiles
function paintedPoint(nodeId: string): { x: number; y: number } {
  const snap = ROAD_SNAP[nodeId];
  if (snap) return { x: snap.x, y: snap.y };
  const tile = MAIN_TILE[nodeId];
  if (tile !== undefined) {
    const node = loopNode(tile);
    return { x: node.x, y: node.y };
  }
  const inner = INNER_POINT[nodeId];
  if (inner) return { x: inner.x, y: inner.y };
  if (nodeId.startsWith("E")) {
    const point = VALLEY_POINT[Number(nodeId.slice(1))] ?? VALLEY_POINT[0]!;
    return { x: point.x, y: point.y };
  }
  if (nodeId.startsWith("H")) {
    const point = HEAVEN_POINT[Number(nodeId.slice(1))] ?? HEAVEN_POINT[0]!;
    return { x: point.x, y: point.y };
  }
  return { x: loopNode(0).x, y: loopNode(0).y };
}

// World pixel on the painted golden stepping tile for a graph node
export function nodeWorld(nodeId: string): { x: number; y: number } {
  if (boardView === "v5") {
    const point = v5WorldPoint(nodeId);
    if (point) return point;
  }
  if (boardView === "v4") {
    const point = v4WorldPoint(nodeId);
    if (point) return point;
  }
  return paintedPoint(nodeId);
}

// True while the turning 3D town is on screen
export function isTown3d(): boolean {
  return boardView === "v5";
}

// Building banner anchor from the painted map, or a verge lot beside the tile
export function plotAnchorWorld(nodeId: string): { x: number; y: number } {
  if (boardView === "v5") {
    const anchor = v5PlotAnchor(nodeId);
    if (anchor) return anchor;
  }
  if (boardView === "v4") {
    const anchor = v4PlotAnchor(nodeId);
    if (anchor) return anchor;
  }
  const tile = MAIN_TILE[nodeId];
  if (tile !== undefined) {
    const node = loopNode(tile);
    if (node.plotAnchor) return { x: node.plotAnchor[0]!, y: node.plotAnchor[1]! };
  }
  const pos = paintedPoint(nodeId);
  let nearest: PaintedNode | null = null;
  let nearestDist = 14;
  for (const node of ALL_TILES) {
    if (!node.plotAnchor) continue;
    const dist = Math.hypot(node.x - pos.x, node.y - pos.y);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = node;
    }
  }
  if (nearest?.plotAnchor) return { x: nearest.plotAnchor[0]!, y: nearest.plotAnchor[1]! };
  const dx = pos.x < WORLD_W / 2 ? 40 : -40;
  const dy = pos.y < WORLD_H / 2 ? 28 : -28;
  return { x: pos.x + dx, y: pos.y + dy };
}

// True when this node is an inner street stone rather than a painted loop tile
export function isInnerStreet(nodeId: string): boolean {
  return INNER_POINT[nodeId] !== undefined;
}

// Public URL of the approved 襄阳古镇 painting, or the painted v4 board behind debug
export function xiangyangMapUrl(): string {
  if (boardView === "v4") return "/assets/maps/xiangyang-map-v4.webp";
  return "/assets/maps/xiangyang-map-v3-concept.webp";
}

// Tiny v4 placeholder shown until the painted board finishes loading
export function xiangyangMapLqipUrl(): string | null {
  if (boardView === "v4") return "/assets/maps/xiangyang-map-v4-lqip.webp";
  return null;
}

// Roof color for an owner seat, or warm terracotta when the lot is empty
export function roofColor(owner: number | null): string {
  if (owner === null || owner < 0) return "#E07A3A";
  return OWNER_ROOF[owner] ?? "#E07A3A";
}

// Owner flag art for seats 0..3
export function ownerFlagUrl(owner: number): string {
  const seat = Math.max(1, Math.min(4, owner + 1));
  return inlineOwnerFlagUrl(seat - 1);
}
