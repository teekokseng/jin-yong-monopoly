import type { Group } from "three";
import type { Expression, HeroId } from "../../engine/types.ts";

export type FigureId = HeroId | "saodiseng";
export type Gesture = "throw" | "cheer" | "recoil" | "strike" | "raiseLeft" | "raiseRight" | "catch";

// Shared board figure: paper puppet or a hero figurine billboard
export interface BoardFigure {
  readonly group: Group;
  readonly shadow: Group;
  lens: { yaw: number; pitch: number };
  pose(input: FigurePose, dt: number): void;
  play(kind: Gesture): void;
  layShadow(floor: number, strength: number): void;
  hold(): void;
  dispose(): void;
}

export interface FigurePose {
  // Compass heading of the body, 0 toward +z
  heading: number;
  walking: boolean;
  // Step count: one full stride every four
  gait: number;
  // Height above the ground, and whether this is the big closing leap
  up: number;
  leaping: boolean;
  gliding?: boolean;
  mood: Expression;
  time: number;
  // Share of full running effort, for the arena
  effort?: number;
}
