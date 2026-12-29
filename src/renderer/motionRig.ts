import type { HeroId } from "../engine/types.ts";

export interface SpriteMotionState {
  x: number;
  y: number;
  jumpZ: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  facing: 1 | -1;
  flipScaleX: number;
  shadowScale: number;
  alpha: number;
  gait: number;
  bend: number;
  phase: number;
}

export interface HopJob {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  ctrlX: number;
  ctrlY: number;
  elapsed: number;
  duration: number;
  fly: boolean;
  boost: boolean;
}

// Fresh foot-anchored rig at a world point
export function makeMotion(x: number, y: number): SpriteMotionState {
  return { x, y, jumpZ: 0, scaleX: 1, scaleY: 1, rotation: 0, facing: 1, flipScaleX: 1, shadowScale: 1, alpha: 1, gait: 0, bend: 0, phase: 0 };
}

// Clamp animation dt so a hitch never skips impact beats
export function clampDt(dt: number): number {
  return Math.min(0.05, Math.max(0, dt));
}

export type GameSpeed = 1 | 2 | 3;

// Speed multiplier: 2× and 3× stay snappy without skipping landings
export function speedMult(speed: GameSpeed): number {
  if (speed === 3) return 3;
  if (speed === 2) return 2;
  return 1;
}

// Ease helpers for hop arcs and UI pops
export function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export function easeOutBack(t: number): number {
  const c = 1.70158;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}

export function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Quadratic Bezier sample
export function quadBezier(a: number, c: number, b: number, t: number): number {
  const u = 1 - t;
  return u * u * a + 2 * u * t * c + t * t * b;
}

// Build a 280ms hop so each tile step stays readable at 1×
export function makeHop(fromX: number, fromY: number, toX: number, toY: number, remaining: number, fly: boolean, boost: boolean): HopJob {
  const midX = (fromX + toX) / 2;
  const midY = (fromY + toY) / 2;
  const dx = toX - fromX;
  const dy = toY - fromY;
  return {
    fromX,
    fromY,
    toX,
    toY,
    ctrlX: midX - dy * 0.14,
    ctrlY: midY + dx * 0.14,
    elapsed: 0,
    duration: 0.35,
    fly,
    boost,
  };
}

// Advance one hop and write squash, facing, and shadow onto the rig
export function tickHop(rig: SpriteMotionState, hop: HopJob, dt: number): boolean {
  hop.elapsed += dt;
  const t = Math.min(1, hop.elapsed / (hop.boost ? hop.duration * 0.84 : hop.duration));
  const dx = hop.toX - hop.fromX;
  if (Math.abs(dx) > 1.5) rig.facing = dx >= 0 ? 1 : -1;
  if (hop.fly) {
    const u = easeInOutQuad(t);
    rig.x = lerp(hop.fromX, hop.toX, u);
    rig.y = lerp(hop.fromY, hop.toY, u);
    rig.jumpZ = 28 + 5 * Math.sin(hop.elapsed * 6);
    rig.scaleX = 1 + 0.03 * Math.sin(hop.elapsed * 8);
    rig.scaleY = 1 - 0.03 * Math.sin(hop.elapsed * 8);
    rig.rotation = rig.facing * 0.1;
  } else if (t < 0.14) {
    rig.x = hop.fromX;
    rig.y = hop.fromY;
    rig.jumpZ = 0;
    rig.scaleX = 1.16;
    rig.scaleY = 0.84;
    rig.rotation = 0;
  } else if (t < 0.86) {
    const u = easeInOutQuad((t - 0.14) / 0.72);
    rig.x = quadBezier(hop.fromX, hop.ctrlX, hop.toX, u);
    rig.y = quadBezier(hop.fromY, hop.ctrlY, hop.toY, u);
    rig.jumpZ = 34 * Math.sin(Math.PI * u);
    rig.scaleX = 0.9;
    rig.scaleY = 1.12;
    rig.rotation = rig.facing * 0.08 * Math.cos(Math.PI * u);
  } else {
    const u = easeOutBack((t - 0.86) / 0.14);
    rig.x = hop.toX;
    rig.y = hop.toY;
    rig.jumpZ = 0;
    rig.scaleX = lerp(1.24, 1, u);
    rig.scaleY = lerp(0.76, 1, u);
    rig.rotation = 0;
  }
  rig.shadowScale = Math.max(0.45, Math.min(1, 1 - rig.jumpZ / 95));
  return t >= 1;
}

// Smooth 90ms facing flip toward the current facing sign
export function tickFacing(rig: SpriteMotionState, dt: number): void {
  const target = rig.facing;
  const step = dt / 0.09;
  if (Math.abs(rig.flipScaleX - target) <= step) rig.flipScaleX = target;
  else rig.flipScaleX += Math.sign(target - rig.flipScaleX) * step;
}

// Idle breathing plus a signature antic after standing still
export function tickIdle(rig: SpriteMotionState, heroId: HeroId | "saodiseng", time: number, idleFor: number): void {
  const breath = Math.sin(time * ((Math.PI * 2) / 2.2));
  rig.scaleY = 1 + 0.025 * breath;
  rig.scaleX = 1 - 0.018 * breath;
  rig.jumpZ = 0;
  rig.rotation = 0;
  if (idleFor < 3.5) {
    rig.shadowScale = 1;
    return;
  }
  const cycle = (idleFor - 3.5) % 5.2;
  if (cycle > 1.7) {
    rig.shadowScale = 1;
    return;
  }
  if (heroId === "linghuchong") {
    rig.rotation = -0.14;
    rig.jumpZ = cycle > 1.2 ? 10 : 0;
  } else if (heroId === "guojing") {
    rig.scaleX = 1.14;
    rig.scaleY = 0.86;
  } else if (heroId === "huangrong") {
    rig.jumpZ = 12 * Math.abs(Math.sin(cycle * 10));
  } else if (heroId === "weixiaobao") {
    rig.scaleY = 0.88;
    rig.rotation = 0.1;
  } else if (heroId === "yangguo") {
    rig.rotation = 0.06 * Math.sin(cycle * 4);
  } else if (heroId === "zhangwuji") {
    rig.x += Math.sin(cycle * 4) * 0.4;
  } else if (heroId === "dongfang") {
    rig.rotation = 0.02 * Math.sin(cycle * 8);
  } else if (heroId === "saodiseng") {
    rig.rotation = 0.08 * Math.sin(time * ((Math.PI * 2) / 1.2));
    rig.jumpZ = 3 * Math.abs(Math.sin(time * 3));
  }
  rig.shadowScale = Math.max(0.45, Math.min(1, 1 - rig.jumpZ / 95));
}

// Fork look-around: tilt and glance toward candidate roads
export function tickForkLook(rig: SpriteMotionState, time: number): void {
  rig.rotation = 0.07 * Math.sin(time * ((Math.PI * 2) / 0.65));
  rig.flipScaleX = Math.sin(time * 2.2) >= 0 ? 1 : -1;
}

// Crowd offsets so 2-4 heroes sharing a node stay readable
export function crowdOffset(index: number, count: number): { x: number; y: number } {
  if (count <= 1) return { x: 0, y: 0 };
  if (count === 2) return index === 0 ? { x: -16, y: -4 } : { x: 16, y: 4 };
  if (count === 3) return [{ x: -18, y: 6 }, { x: 18, y: 6 }, { x: 0, y: -14 }][index] ?? { x: 0, y: 0 };
  return [{ x: -18, y: -10 }, { x: 18, y: -10 }, { x: -18, y: 10 }, { x: 18, y: 10 }][index] ?? { x: 0, y: 0 };
}
