// Orbit camera over flat ground, written without the 3D library so the board can project before it loads.
// Ground x runs east and ground y runs south; height is up.

export const TOWN_FOV = 26;

export interface TownView {
  x: number;
  y: number;
  // CSS pixels per ground unit at the look-at point
  scale: number;
  yaw: number;
  pitch: number;
  width: number;
  height: number;
  // Screen shift of the look-at point, so it sits clear of the HUD
  shiftX: number;
  shiftY: number;
}

// Focal length in CSS pixels
export function focalPx(view: TownView): number {
  return view.height / 2 / Math.tan((TOWN_FOV * Math.PI) / 360);
}

// Camera distance from the look-at point
export function eyeDistance(view: TownView): number {
  return focalPx(view) / view.scale;
}

// Ground point to CSS pixels, with k the pixels per unit at that depth
export function projectTown(view: TownView, x: number, y: number, up = 0): { x: number; y: number; k: number; depth: number } {
  const dist = eyeDistance(view);
  const sy = Math.sin(view.yaw);
  const cy = Math.cos(view.yaw);
  const sp = Math.sin(view.pitch);
  const cp = Math.cos(view.pitch);
  const dx = x - view.x;
  const dz = y - view.y;
  const across = dx * cy - dz * sy;
  const toward = dx * sy + dz * cy;
  const rise = up * cp - toward * sp;
  const depth = Math.max(1, dist - toward * cp - up * sp);
  const k = focalPx(view) / depth;
  return { x: view.width / 2 + view.shiftX + across * k, y: view.height / 2 + view.shiftY - rise * k, k, depth };
}

// CSS pixels back to the ground
export function unprojectTown(view: TownView, sx: number, sy: number): { x: number; y: number } {
  const focal = focalPx(view);
  const dist = focal / view.scale;
  const px = sx - view.width / 2 - view.shiftX;
  const py = sy - view.height / 2 - view.shiftY;
  const sp = Math.sin(view.pitch);
  const cp = Math.cos(view.pitch);
  // Ray in camera-aligned ground axes: "across" and "toward the viewer"
  const down = focal * sp + py * cp;
  const t = (dist * sp) / Math.max(focal * 0.05, down);
  const across = px * t;
  const toward = dist * cp - (focal * cp - py * sp) * t;
  const sinY = Math.sin(view.yaw);
  const cosY = Math.cos(view.yaw);
  return { x: view.x + across * cosY + toward * sinY, y: view.y - across * sinY + toward * cosY };
}

// Turn a ground direction into a screen direction (y grows down the screen)
export function screenDir(yaw: number, dx: number, dy: number): { x: number; y: number } {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

// Signed shortest turn from one angle to another
export function turnBetween(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// The four corner views, a quarter turn apart
export function cornerYaw(index: number): number {
  return -Math.PI / 4 + (index * Math.PI) / 2;
}

// Keep the current corner unless the walk would come toward the viewer, then take the smallest turn that faces it away
export function yawForWalk(yaw: number, dx: number, dy: number): number {
  const len = Math.hypot(dx, dy);
  if (len < 1 || screenDir(yaw, dx, dy).y / len < 0.25) return yaw;
  let best = yaw;
  let bestCost = Infinity;
  for (let i = 0; i < 4; i++) {
    const option = cornerYaw(i);
    if (screenDir(option, dx, dy).y / len > 0.05) continue;
    const cost = Math.abs(turnBetween(yaw, option));
    if (cost < bestCost - 1e-6) {
      bestCost = cost;
      best = option;
    }
  }
  return yaw + turnBetween(yaw, best);
}
