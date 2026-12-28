import paintedNodes from "../data/xiangyang-v3-nodes.json";

export const WORLD_W = 1280;
export const WORLD_H = 720;
export const MAP_ZOOM = 1.65;

interface PaintedNode {
  id: number;
  x: number;
  y: number;
  plotAnchor?: number[];
}

const MAIN_LOOP = paintedNodes.mainLoop as PaintedNode[];
const WEST_BRANCH = paintedNodes.westMarketBranch as Array<{ x: number; y: number }>;

const OWNER_ROOF = ["#E8453C", "#2E86DE", "#27AE60", "#F4B400"] as const;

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
  if (nodeId.startsWith("M")) {
    const node = loopNode(Number(nodeId.slice(1)));
    return { x: node.x, y: node.y };
  }
  if (nodeId.startsWith("E")) {
    const point = WEST_BRANCH[Number(nodeId.slice(1))] ?? WEST_BRANCH[0]!;
    return { x: point.x, y: point.y };
  }
  const heaven = loopNode(32 + Number(nodeId.slice(1)));
  return { x: heaven.x, y: heaven.y };
}

// World pixel on the painted golden stepping tile for a graph node
export function nodeWorld(nodeId: string): { x: number; y: number } {
  return paintedPoint(nodeId);
}

// Building banner anchor from the painted map, or a spot beside the tile
export function plotAnchorWorld(nodeId: string): { x: number; y: number } {
  if (nodeId.startsWith("M")) {
    const node = loopNode(Number(nodeId.slice(1)));
    if (node.plotAnchor) return { x: node.plotAnchor[0]!, y: node.plotAnchor[1]! };
  }
  const pos = paintedPoint(nodeId);
  return { x: pos.x + 28, y: pos.y - 18 };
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
