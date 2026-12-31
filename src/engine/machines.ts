import { DICE_MACHINES, REEL_STRIPS, WHEEL_SLOTS } from "../data/diceMachines.ts";
import { isCalendar } from "./calendar.ts";
import { hunch, prospectOf } from "./skill.ts";
import type { GameState, MachineId, PlayerState, Spin } from "./types.ts";

export const MACHINE_MAX = 12;
export const SEVEN = "七";
export const TREASURE = "宝";
const SHOOT_AGAIN = new Set(["再", "×2"]);

// Same share in [0, 1) for one turn however often it is asked, even after an item has been used
function turnShare(state: GameState): number {
  let t = (Math.imul(state.seed + 1, 0x9e3779b1) ^ Math.imul(state.turnSerial + 7, 0x85ebca6b)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Which way of throwing this turn uses. Short throws and online rooms keep the plain bar
export function machineFor(state: GameState, player: PlayerState, span: { max: number }): MachineId {
  if (!isCalendar(state) || state.onlineRoom || player.zone !== "main" || span.max <= 3) return "bar";
  const pool: [MachineId, number][] = [
    ["wheel", DICE_MACHINES.wheel.chance],
    ["pachislot", DICE_MACHINES.pachislot.chance],
    ["bar", DICE_MACHINES.bar.chance],
  ];
  let left = turnShare(state) * pool.reduce((sum, [, chance]) => sum + Math.max(0, chance), 0);
  for (const [id, chance] of pool) {
    left -= Math.max(0, chance);
    if (left < 0) return id;
  }
  return "bar";
}

export function jackpotOf(state: GameState): number {
  return state.jackpot ?? DICE_MACHINES.jackpot.start;
}

// A full bar of 内力 makes this spin the easy one
export function isPowered(player: PlayerState): boolean {
  return (player.charge ?? 0) >= DICE_MACHINES.power.full;
}

export interface SpinPay {
  steps: number;
  silver: number;
  hit: boolean;
  jackpot: boolean;
  // Lights gained; an iron ball or the reels only
  charge: number;
}

// True when a machine could really have stopped like this
export function spinIsLegal(spin: Spin): boolean {
  if (!Number.isInteger(spin.goal) || spin.goal < 1 || spin.goal > MACHINE_MAX) return false;
  if (spin.machine === "wheel") {
    const gongs = spin.gongs ?? 0;
    return spin.symbols.length === 1 && WHEEL_SLOTS.includes(spin.symbols[0]!) && !SHOOT_AGAIN.has(spin.symbols[0]!) && Number.isInteger(gongs) && gongs >= 0 && gongs <= DICE_MACHINES.prizes.gongMax;
  }
  return spin.machine === "pachislot" && spin.symbols.length === REEL_STRIPS.length && spin.symbols.every((symbol, i) => REEL_STRIPS[i]!.includes(symbol));
}

// What a finished spin is worth. The machine on screen and the rules both read it from here
export function settleSpin(spin: Spin, pot: number): SpinPay {
  const { prizes, power } = DICE_MACHINES;
  if (spin.machine === "wheel") {
    const slot = spin.symbols[0]!;
    const gongs = spin.gongs ?? 0;
    const times = (spin.gold ? 2 : 1) * (spin.double ? 2 : 1);
    const number = Number(slot) || 0;
    const hit = number === spin.goal;
    const steps = number || (slot === TREASURE || slot === "金" ? 3 : 1);
    const slotPay = slot === "金" ? prizes.wheelGold : slot === "滑" ? -prizes.wheelSlip : hit ? prizes.goal : 0;
    const charge = spin.gold ? 0 : (hit ? power.onGoal : 0) + (gongs > 0 ? power.otherwise : 0);
    return { steps, silver: (slotPay + gongs * prizes.gong) * times + (slot === TREASURE ? pot : 0), hit, jackpot: slot === TREASURE, charge };
  }
  const sum = spin.symbols.reduce((total, symbol) => total + (Number(symbol) || 0), 0);
  const same = spin.symbols.every((symbol) => symbol === spin.symbols[0]);
  if (same && spin.symbols[0] === SEVEN) return { steps: 7, silver: pot, hit: spin.goal === 7, jackpot: true, charge: power.onGoal };
  if (same && spin.symbols[0] === TREASURE) return { steps: 3, silver: prizes.threeTreasure, hit: spin.goal === 3, jackpot: false, charge: power.onGoal };
  const hit = sum === spin.goal;
  const treasures = spin.symbols.filter((symbol) => symbol === TREASURE).length;
  return {
    steps: Math.max(1, sum),
    silver: treasures * prizes.treasure + (hit ? prizes.goal : 0) + (same ? prizes.threeSame : 0),
    hit,
    jackpot: false,
    charge: hit ? power.onGoal : power.otherwise,
  };
}

// The number most worth reaching. The reels cannot show 1 or 2 with three plain numbers, so those start at 3
export function bestGoal(state: GameState, player: PlayerState, machine: MachineId): number {
  let best = 3;
  let bestWorth = -Infinity;
  for (let n = machine === "pachislot" ? 3 : 1; n <= MACHINE_MAX; n++) {
    const worth = prospectOf(state, player, n).worth - (player.heroId === "guojing" && n === 1 ? 100 : 0);
    if (worth > bestWorth) {
      bestWorth = worth;
      best = n;
    }
  }
  return best;
}

// A computer's spin: steady now and then, and the same again when a match is replayed
export function computerSpin(state: GameState, player: PlayerState, machine: "wheel" | "pachislot"): Spin {
  const goal = bestGoal(state, player, machine);
  const luck = hunch(state, 11);
  const { hitRate, jackpotRate } = DICE_MACHINES.computer;
  const pick = (salt: number, count: number) => Math.min(count - 1, Math.floor(hunch(state, salt) * count));
  if (machine === "wheel") {
    const plain = WHEEL_SLOTS.filter((slot) => !SHOOT_AGAIN.has(slot) && slot !== TREASURE);
    const slot = luck < jackpotRate ? TREASURE : luck < jackpotRate + hitRate ? String(goal) : plain[pick(12, plain.length)]!;
    return { machine, goal, symbols: [slot], gongs: hunch(state, 13) < 0.35 ? 1 : 0 };
  }
  if (luck < jackpotRate) return { machine, goal, symbols: [SEVEN, SEVEN, SEVEN] };
  if (luck >= jackpotRate + hitRate) return { machine, goal, symbols: REEL_STRIPS.map((strip, i) => strip[pick(12 + i, strip.length)]!) };
  const symbols: string[] = [];
  for (let left = goal, reels = REEL_STRIPS.length; reels > 0; reels--) {
    const low = Math.max(1, left - 4 * (reels - 1));
    const high = Math.min(4, left - (reels - 1));
    const n = low + pick(15 + reels, high - low + 1);
    symbols.push(String(n));
    left -= n;
  }
  return { machine, goal, symbols };
}
