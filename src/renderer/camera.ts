import { TILE_SIZE, WORLD_H, WORLD_W, clamp } from "../world/tilemap.ts";

export interface FollowCamera {
  x: number;
  y: number;
  scale: number;
  overview: boolean;
  dragX: number;
  dragY: number;
}

// Fresh follow camera parked on the opening tile
export function makeFollowCamera(targetX: number, targetY: number): FollowCamera {
  return { x: targetX, y: targetY, scale: 1, overview: false, dragX: 0, dragY: 0 };
}

// Responsive cartoon zoom that keeps about 12×7 tiles on screen
export function cartoonScale(viewW: number, viewH: number, overview: boolean): number {
  const tight = Math.max(viewW / (12 * TILE_SIZE), viewH / (7.2 * TILE_SIZE));
  if (!overview) return tight;
  const wide = Math.max(viewW / WORLD_W, viewH / WORLD_H);
  return Math.max(wide, tight * 0.72);
}

// Critically damped follow, then clamp so the viewport never leaves the town
export function tickFollowCamera(
  camera: FollowCamera,
  targetX: number,
  targetY: number,
  viewW: number,
  viewH: number,
  dt: number,
): void {
  camera.scale = cartoonScale(viewW, viewH, camera.overview);
  const alpha = 1 - Math.exp(-10 * dt);
  const wantX = targetX + camera.dragX;
  const wantY = targetY + camera.dragY;
  camera.x += (wantX - camera.x) * alpha;
  camera.y += (wantY - camera.y) * alpha;
  clampCamera(camera, viewW, viewH);
}

// Keep the camera window strictly inside the 2304×1536 town
export function clampCamera(camera: FollowCamera, viewW: number, viewH: number): void {
  const halfW = viewW / (2 * camera.scale);
  const halfH = viewH / (2 * camera.scale);
  const minX = halfW;
  const maxX = WORLD_W - halfW;
  const minY = halfH;
  const maxY = WORLD_H - halfH;
  camera.x = maxX < minX ? WORLD_W / 2 : clamp(camera.x, minX, maxX);
  camera.y = maxY < minY ? WORLD_H / 2 : clamp(camera.y, minY, maxY);
}

// Top-left of the camera window in world pixels
export function cameraOrigin(camera: FollowCamera, viewW: number, viewH: number): { x: number; y: number } {
  return {
    x: camera.x - viewW / (2 * camera.scale),
    y: camera.y - viewH / (2 * camera.scale),
  };
}
