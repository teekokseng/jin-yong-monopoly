import { MAP_V2, nodeById, startNodeId } from "../data/mapV2.ts";
import type { GameState, PlayerState } from "./types.ts";

// Forward neighbors that refuse an automatic U-turn
export function forwardNeighbors(player: PlayerState): string[] {
  const node = nodeById(player.nodeId);
  if (player.zone !== "main") return node.neighbors.slice();
  const forward = node.neighbors.filter((id) => id !== player.lastNodeId);
  if (forward.length > 0) return forward;
  if (node.neighbors.length === 1) return node.neighbors.slice();
  return player.lastNodeId ? [player.lastNodeId] : node.neighbors.slice();
}

// Shortest hop count between two nodes, or 99 when unreachable
export function hopDistance(fromId: string, toId: string): number {
  if (fromId === toId) return 0;
  const seen = new Set<string>([fromId]);
  const queue: Array<{ id: string; dist: number }> = [{ id: fromId, dist: 0 }];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const node = nodeById(cur.id);
    for (const next of node.neighbors) {
      if (seen.has(next)) continue;
      if (next === toId) return cur.dist + 1;
      seen.add(next);
      queue.push({ id: next, dist: cur.dist + 1 });
    }
  }
  return 99;
}

// Walk backward along lastNodeId, then any neighbor, for knockback
export function knockbackNode(player: PlayerState, steps: number): string {
  let nodeId = player.nodeId;
  let last = player.lastNodeId;
  for (let i = 0; i < steps; i++) {
    const node = nodeById(nodeId);
    const back = last && node.neighbors.includes(last) ? last : node.neighbors[0];
    if (!back) break;
    last = nodeId;
    nodeId = back;
  }
  return nodeId;
}

// True when every main edge is undirected and symmetric
export function mainGraphSymmetric(): boolean {
  for (const node of MAP_V2) {
    if (node.zone !== "main") continue;
    for (const next of node.neighbors) {
      const other = nodeById(next);
      if (other.zone !== "main") return false;
      if (!other.neighbors.includes(node.id)) return false;
    }
  }
  return true;
}

// True when every main node is reachable from 襄阳城门
export function mainReachableFromStart(): boolean {
  const start = startNodeId();
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const next of nodeById(id).neighbors) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return MAP_V2.filter((node) => node.zone === "main").every((node) => seen.has(node.id));
}

// Living rivals sharing a node with the mover
export function rivalsOnNode(state: GameState, player: PlayerState): PlayerState[] {
  return state.players.filter((other) => other.alive && other.id !== player.id && other.nodeId === player.nodeId && other.zone === player.zone);
}

// Where a fork choice leads with these steps: the landing tile, or another fork first
export function forkOutcome(fromId: string, choiceId: string, steps: number): { nodeId: string; again: boolean } {
  let last = fromId;
  let here = choiceId;
  for (let left = steps - 1; left > 0; left--) {
    const ahead = nodeById(here).neighbors.filter((id) => id !== last);
    if (ahead.length !== 1) return { nodeId: here, again: true };
    last = here;
    here = ahead[0]!;
  }
  return { nodeId: here, again: false };
}
