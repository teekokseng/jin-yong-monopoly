import { nodeById, startNodeId } from "../data/mapV2.ts";
import { isCalendar } from "./calendar.ts";
import { buyCost, computeToll, propertyAt } from "./characters.ts";
import { forwardNeighbors } from "./graph.ts";
import { nextFloat, nextInt } from "./rng.ts";
import type { AimGrip, GameState, ItemId, ParryGrade, PlayerState } from "./types.ts";

// How often an aimed throw lands exactly on the number, by how cleanly the needle was stopped
export const AIM_ODDS: Record<AimGrip, number> = { sharp: 0.9, close: 0.6, loose: 0.3 };

// Share of the toll that is still paid after each kind of dodge
export const PARRY_SHARE: Record<ParryGrade, number> = { perfect: 0.2, good: 0.6, none: 1, miss: 1.2 };

// Silver thrown by the crowd when the needle stops dead on the mark
export const SHARP_TIP = 60;

// Tolls under this are not worth stopping the game for
export const PARRY_FLOOR = 40;

// Bags dealt before the first throw: useful at once, and none of them stops a rival from playing
export const OPENING_ITEMS: readonly ItemId[] = ["control_dice", "roadblock", "fly_cloud", "reverse_rent", "finger_snipe", "clone_split"];

// Aim at one number; a miss drifts to a neighbour, and a sloppy one can go anywhere
export function throwAimed(state: { rngState: number }, aim: number, grip: AimGrip, span: { min: number; max: number }): number {
  const want = Math.max(span.min, Math.min(span.max, Math.round(aim)));
  if (nextFloat(state) < AIM_ODDS[grip]) return want;
  if (grip === "loose" && nextFloat(state) < 0.4) return nextInt(state, span.min, span.max);
  const beside = [want - 1, want + 1].filter((n) => n >= span.min && n <= span.max);
  return beside[nextInt(state, 0, beside.length - 1)] ?? want;
}

// The tile a throw of this many steps ends on, or the junction where the way splits first
export function landingFor(player: PlayerState, steps: number): { nodeId: string; fork: boolean } {
  const walker = { ...player };
  for (let left = steps; left > 0; left--) {
    const ahead = forwardNeighbors(walker);
    if (ahead.length !== 1) return { nodeId: walker.nodeId, fork: ahead.length > 1 };
    walker.lastNodeId = walker.nodeId;
    walker.nodeId = ahead[0]!;
  }
  return { nodeId: walker.nodeId, fork: false };
}

export interface Prospect {
  nodeId: string;
  text: string;
  tone: "good" | "bad" | "plain";
  // Rough worth in silver, for the computers
  worth: number;
  // True when a junction comes first, so this is only the best of several ends
  fork?: boolean;
}

// What waits on the tile that this number reaches
export function prospectOf(state: GameState, player: PlayerState, steps: number): Prospect {
  const { nodeId, fork } = landingFor(player, steps);
  return fork && player.zone === "main" ? { ...bestEnd(state, player, steps), fork: true } : prospectAt(state, player, nodeId);
}

// Best tile that can be reached with this many steps, taking every turn into account
export function bestEnd(state: GameState, player: PlayerState, steps: number): Prospect {
  const ends = new Set<string>();
  const walk = (nodeId: string, lastNodeId: string | null, left: number): void => {
    if (left === 0) {
      ends.add(nodeId);
      return;
    }
    for (const next of forwardNeighbors({ ...player, nodeId, lastNodeId })) walk(next, nodeId, left - 1);
  };
  walk(player.nodeId, player.lastNodeId, steps);
  return [...ends].map((nodeId) => prospectAt(state, player, nodeId)).reduce((best, one) => (one.worth > best.worth ? one : best));
}

function prospectAt(state: GameState, player: PlayerState, nodeId: string): Prospect {
  const node = nodeById(nodeId);
  const say = (text: string, tone: Prospect["tone"], worth: number): Prospect => ({ nodeId, text, tone, worth });
  if (player.zone !== "main") return say(player.zone === "unlucky" ? "谷中" : "岛上", "plain", 0);
  if (state.roadblockNode === nodeId && state.roadblockOwner !== player.id) return say("路障", "bad", -60);
  const prop = propertyAt(state, nodeId);
  if (prop) {
    if (prop.owner === null) {
      const price = buyCost(player, node.basePrice ?? 0);
      return player.cash >= price ? say("可买", "good", 90 + price / 6) : say("缺银", "plain", 0);
    }
    if (prop.owner === player.id) return prop.level < 4 ? say("升级", "good", 80 + prop.level * 25) : say("自家", "plain", 10);
    if (player.flyTurns > 0) return say("免租", "plain", 0);
    const toll = computeToll(state, player, prop);
    return player.reverseTurns > 0 ? say("收" + toll, "good", toll) : say("付" + toll, "bad", -toll);
  }
  switch (node.type) {
    case "trap": return say("险地", "bad", -140);
    case "jail": return say("大牢", "bad", -160);
    case "minigame": return say("比武", "good", 70);
    case "shrine": return say("奇缘", "good", 50);
    case "shop": return say("道具", "good", 30);
    case "bank": return say("钱庄", "plain", 15);
    case "heaven_gate": return say("仙岛", "plain", 20);
    default: return say(nodeId === startNodeId() ? "城门" : "空地", "plain", 5);
  }
}

// Fixed pseudo-random share in [0, 1) from the position, so a computer's choice replays the same
export function hunch(state: GameState, salt: number): number {
  let t = (state.rngState ^ Math.imul(state.turnSerial + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Whether landing on a rival's plot opens the dodge
export function parryOpens(state: GameState, toll: number): boolean {
  return isCalendar(state) && toll >= PARRY_FLOOR;
}
