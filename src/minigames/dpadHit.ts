// Painted d-pad hit test. Pure data, no DOM.

export const DPAD_DEAD = 0.22;
export const TAP_ZONE_MIN_PX = 120;
export const TAP_ZONE_MAX_PX = 160;
export const TAP_ZONE_IDLE_OPACITY = 0.85;

export type DpadDir = "left" | "right" | "up" | "down";

// Direction under a point on the d-pad, or null inside the centre dead zone
export function dpadHit(x: number, y: number, size: number): DpadDir | null {
  const cx = size / 2;
  const cy = size / 2;
  const dx = x - cx;
  const dy = y - cy;
  const radius = Math.hypot(dx, dy);
  if (radius < size * DPAD_DEAD) return null;
  if (radius > size * 0.52) return null;
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy < 0 ? "up" : "down";
}

// Map a d-pad wedge onto the arcade left or right control
export function dpadToSide(dir: DpadDir): "left" | "right" {
  return dir === "left" || dir === "up" ? "left" : "right";
}
