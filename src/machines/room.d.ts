import type { Spin } from "../engine/types.ts";

export interface MachineView {
  // idle: waiting for the lever; rolling; choose: pick one of several balls; done: showing the pay-out
  phase: "idle" | "rolling" | "choose" | "done";
  say: string;
  // Reels that can still be stopped, left to right
  live: boolean[];
  choices: string[];
  // False once the lever has been pulled, so the turn cannot be taken back
  canLeave: boolean;
}

export interface OpenOptions {
  goal: number;
  goalText: string;
  pot: number;
  charge: number;
  powered: boolean;
  gold: boolean;
  onView: (view: MachineView) => void;
  onDone: (spin: Spin) => void;
}

export interface MachineRoom {
  canvas: HTMLCanvasElement;
  open: (id: Spin["machine"], options: OpenOptions) => void;
  close: () => void;
  setGoal: (goal: number, text: string) => void;
  setGold: (gold: boolean) => void;
  // Space taken by the controls, in pixels
  setInsets: (right: number, bottom: number) => void;
  pull: () => void;
  stop: (reel: number) => void;
  // The next sensible press: pull, stop the next reel, or skip the pay-out
  act: () => void;
  choose: (symbol: string) => void;
  tap: (clientX: number, clientY: number) => void;
  debug: () => Record<string, unknown>;
}

// One room for both machines, built once and kept
export function machineRoom(): Promise<MachineRoom>;
