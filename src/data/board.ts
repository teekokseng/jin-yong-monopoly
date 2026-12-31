import v3Nodes from "./xiangyang-v3-nodes.json" with { type: "json" };
import {
  DISTRICT_COLOR,
  DISTRICT_NAMES,
  MAP_V3,
  replaceActiveMap,
  type DistrictId,
  type NodeKind,
} from "./mapV2.ts";
import { buildV4Map, V4, v4Edges, v4Forks, v4MedianSpacing } from "./boardGraph.ts";
import { buildV5Map, V5_DISTRICT_COLOR, V5_DISTRICT_NAMES, V5_HEIGHT, V5_UNIT, V5_WIDTH } from "./boardV5.ts";
import { medianSpacing } from "./boardMotion.ts";
import { setLayoutWorld } from "../ui/layoutMode.ts";

export type BoardId = "v3" | "v4" | "v5";

export const HANDLED_TILE_TYPES: NodeKind[] = [
  "start",
  "property",
  "shop",
  "trap",
  "minigame",
  "shrine",
  "bank",
  "heaven_gate",
  "unlucky",
  "heaven",
  "jail",
  "crossroads",
];

const V3_DISTRICT_NAMES: Record<DistrictId, string> = { ...DISTRICT_NAMES };
const V3_DISTRICT_COLOR: Record<DistrictId, string> = { ...DISTRICT_COLOR };
const V4_DISTRICT_NAMES: Partial<Record<DistrictId, string>> = {
  A: "城门/市集",
  B: "码头",
  C: "运河/石桥",
  D: "寺庙/书院",
  E: "钱庄",
  F: "校场",
  G: "山神庙山道",
};

export let activeBoardId: BoardId = "v3";
export let defaultBoardId: BoardId = "v5";

// Change the board used by brand-new matches
export function setDefaultBoard(id: BoardId): void {
  defaultBoardId = id;
}

export { v4Edges, v4Forks };

// Median painted spacing of the v3 stepping-tile loop
export function v3MedianSpacing(): number {
  const loop = v3Nodes.mainLoop as Array<{ x: number; y: number }>;
  const distances: number[] = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    distances.push(Math.hypot(a.x - b.x, a.y - b.y));
  }
  return medianSpacing(distances);
}

// Painted world size and median stop spacing for a board
export function boardViewOf(id: BoardId): { width: number; height: number; tileSpan: number } {
  if (id === "v5") return { width: V5_WIDTH, height: V5_HEIGHT, tileSpan: V5_UNIT };
  if (id === "v4") return { width: V4.width, height: V4.height, tileSpan: v4MedianSpacing() };
  return { width: 1280, height: 720, tileSpan: v3MedianSpacing() };
}

// Switch the live graph, painting, and camera world to v3 or the v4 board
export function activateBoard(id: BoardId): void {
  activeBoardId = id;
  const view = boardViewOf(id);
  if (id === "v5") {
    replaceActiveMap(buildV5Map(MAP_V3.filter((node) => node.zone !== "main")));
    Object.assign(DISTRICT_NAMES, V5_DISTRICT_NAMES);
    Object.assign(DISTRICT_COLOR, V5_DISTRICT_COLOR);
    setLayoutWorld(view.width, view.height, view.tileSpan, 1.5);
    return;
  }
  if (id === "v4") {
    replaceActiveMap(buildV4Map());
    Object.assign(DISTRICT_NAMES, V4_DISTRICT_NAMES);
    Object.assign(DISTRICT_COLOR, V3_DISTRICT_COLOR);
    setLayoutWorld(view.width, view.height, view.tileSpan, view.tileSpan / v3MedianSpacing());
    return;
  }
  replaceActiveMap(MAP_V3.map((node) => ({ ...node, neighbors: node.neighbors.slice() })));
  Object.assign(DISTRICT_NAMES, V3_DISTRICT_NAMES);
  Object.assign(DISTRICT_COLOR, V3_DISTRICT_COLOR);
  setLayoutWorld(view.width, view.height, view.tileSpan, 1);
}

// Board requested by the query, otherwise the current default town
export function boardFromSearch(search: string): BoardId {
  const params = new URLSearchParams(search);
  if (params.get("board") === "v3") return "v3";
  if (params.get("board") === "v4") return "v4";
  if (params.get("board") === "v5") return "v5";
  return defaultBoardId;
}

// Board stored on a match or room, ignoring the URL and the current default
export function boardIdFromSaved(saved: { boardId?: string } | null | undefined): BoardId {
  return saved?.boardId === "v5" || saved?.boardId === "v4" ? saved.boardId : "v3";
}
