import type { Expression, HeroId } from "../../engine/types.ts";

export type FigureId = HeroId | "saodiseng";
export type Gesture = "throw" | "cheer" | "recoil" | "strike" | "raiseLeft" | "raiseRight" | "catch";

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
