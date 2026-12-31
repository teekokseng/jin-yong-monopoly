import v4Nodes from "./xiangyang-v4-nodes.json" with { type: "json" };
import { MAP_V2, MAP_V3, type DistrictId, type MapNode, type NodeKind } from "./mapV2.ts";
import { medianSpacing, viaWaypoints, type MotionPoint } from "./boardMotion.ts";

export interface V4Node {
  id: number;
  x: number;
  y: number;
  label: string;
  type: NodeKind;
  district?: DistrictId;
  price?: number;
  plotAnchor?: number[];
  next?: number[];
}

export interface V4Fork {
  node: number;
  choices: number[];
  rejoins: number;
  branch: string;
}

export interface V4Edge {
  from: number;
  to: number;
  via?: Array<{ x: number; y: number } | number[]>;
}

interface V4Board {
  width: number;
  height: number;
  edges: Array<V4Edge | number[]>;
  forks: V4Fork[];
  via?: Record<string, Array<{ x: number; y: number } | number[]>>;
  [key: string]: unknown;
}

export const V4 = v4Nodes as V4Board;

// Gate-lot anchors that sat on the 襄阳 arch or the city wall
const GATE_PLOT_NUDGE: Array<{ from: [number, number]; to: [number, number] }> = [
  { from: [700, 915], to: [615, 910] },
  { from: [470, 845], to: [545, 855] },
  { from: [948, 748], to: [940, 880] },
];

// True when a JSON value is a painted stop rather than an edge or fork row
function isStop(value: unknown): value is V4Node {
  if (!value || typeof value !== "object") return false;
  const stop = value as V4Node;
  return typeof stop.id === "number" && typeof stop.x === "number" && typeof stop.y === "number" && typeof stop.type === "string";
}

// Read either the new {from,to} edge or an older [from,to] pair
export function v4EdgeEnds(edge: V4Edge | number[]): { from: number; to: number } {
  if (Array.isArray(edge)) return { from: edge[0]!, to: edge[1]! };
  return { from: edge.from, to: edge.to };
}

// Prefix a v4 stop so it cannot collide with a v3 id
export function v4NodeId(id: number): string {
  return "V" + id;
}

// Every painted stop on the v4 board, including arrays the designer adds later
export function v4Stops(): V4Node[] {
  const stops: V4Node[] = [];
  const seen = new Set<number>();
  for (const value of Object.values(V4)) {
    if (!Array.isArray(value) || !value.length || !isStop(value[0])) continue;
    for (const entry of value) {
      if (!isStop(entry) || seen.has(entry.id)) continue;
      seen.add(entry.id);
      stops.push(entry);
    }
  }
  return stops;
}

// Straight neighbour spacing; via points bend the walk and do not change the median
export function v4MedianSpacing(): number {
  const byId = new Map(v4Stops().map((stop) => [stop.id, stop]));
  const distances: number[] = [];
  for (const edge of V4.edges) {
    const ends = v4EdgeEnds(edge);
    const a = byId.get(ends.from);
    const b = byId.get(ends.to);
    if (!a || !b) continue;
    distances.push(Math.hypot(a.x - b.x, a.y - b.y));
  }
  return medianSpacing(distances);
}

// Build the live v4 graph from explicit edges, then append the side zones
export function buildV4Map(): MapNode[] {
  const neighbors = new Map<string, string[]>();
  for (const stop of v4Stops()) neighbors.set(v4NodeId(stop.id), []);
  for (const edge of V4.edges) {
    const ends = v4EdgeEnds(edge);
    const a = v4NodeId(ends.from);
    const b = v4NodeId(ends.to);
    const left = neighbors.get(a);
    const right = neighbors.get(b);
    if (!left || !right) continue;
    if (!left.includes(b)) left.push(b);
    if (!right.includes(a)) right.push(a);
  }
  const main: MapNode[] = v4Stops().map((stop) => ({
    id: v4NodeId(stop.id),
    name: stop.label,
    type: stop.type,
    zone: "main",
    x: (stop.x / V4.width) * 100,
    y: (stop.y / V4.height) * 100,
    neighbors: neighbors.get(v4NodeId(stop.id)) ?? [],
    district: stop.district,
    basePrice: stop.price,
  }));
  const sides = MAP_V3.filter((node) => node.zone !== "main").map((node) => ({ ...node, neighbors: node.neighbors.slice() }));
  return [...main, ...sides];
}

// Painted pixel for a v4 stop, or null when the id is not on that board
export function v4WorldPoint(nodeId: string): { x: number; y: number } | null {
  if (!nodeId.startsWith("V")) return null;
  const id = Number(nodeId.slice(1));
  const stop = v4Stops().find((entry) => entry.id === id);
  if (!stop) return null;
  return { x: stop.x, y: stop.y };
}

// Via points for one hop, preferring the edge record and falling back to the map
export function v4ViaPoints(fromId: string, toId: string): MotionPoint[] {
  if (!fromId.startsWith("V") || !toId.startsWith("V")) return [];
  const from = Number(fromId.slice(1));
  const to = Number(toId.slice(1));
  for (const edge of V4.edges) {
    if (Array.isArray(edge) || !edge.via?.length) continue;
    if (edge.from === from && edge.to === to) return viaWaypoints({ [from + "->" + to]: edge.via }, from, to);
    if (edge.from === to && edge.to === from) return viaWaypoints({ [to + "->" + from]: edge.via }, from, to);
  }
  return viaWaypoints(V4.via, from, to);
}

// Draft fork table used by verify and the debug board
export function v4Forks(): V4Fork[] {
  return V4.forks;
}

// Raw v4 edge list
export function v4Edges(): Array<V4Edge | number[]> {
  return V4.edges;
}

// Optional via map from the nodes JSON
export function v4ViaMap(): Record<string, Array<{ x: number; y: number } | number[]>> {
  return V4.via ?? {};
}

// Building anchor for a v4 property, nudged off the gate or wall when needed
export function v4PlotAnchor(nodeId: string): { x: number; y: number } | null {
  if (!nodeId.startsWith("V")) return null;
  const id = Number(nodeId.slice(1));
  const stop = v4Stops().find((entry) => entry.id === id);
  if (!stop?.plotAnchor) return null;
  const anchor = stop.plotAnchor;
  const nudge = GATE_PLOT_NUDGE.find((entry) => anchor[0] === entry.from[0] && anchor[1] === entry.from[1]);
  if (nudge) return { x: nudge.to[0], y: nudge.to[1] };
  return { x: anchor[0]!, y: anchor[1]! };
}

// First painted step off the start tile
export function startExitNodeId(): string {
  // The street map opens both ways, so the player picks the first direction
  if (MAP_V2.some((node) => node.id.startsWith("T"))) return "";
  const start = v4Stops().find((stop) => stop.type === "start");
  if (MAP_V2.some((node) => node.id.startsWith("V")) && start?.next?.length) return v4NodeId(start.next[0]!);
  const opening = MAP_V2.find((node) => node.type === "start");
  return opening?.neighbors.find((id) => id === "M1") ?? opening?.neighbors[0] ?? "M1";
}
