import { MAP_ZOOM, WORLD_H, WORLD_W, clamp } from "../world/tilemap.ts";

export interface FollowCamera {
  x: number;
  y: number;
  scale: number;
  overview: boolean;
  dragX: number;
  dragY: number;
}

// Fresh follow camera parked on the opening tile at the play zoom
export function makeFollowCamera(targetX: number, targetY: number): FollowCamera {
  return { x: targetX, y: targetY, scale: MAP_ZOOM, overview: false, dragX: 0, dragY: 0 };
}

// Play zoom stays near 1.2×; panorama uses the cover scale so the whole town fits
export function cartoonScale(viewW: number, viewH: number, overview: boolean): number {
  const fill = Math.max(viewW / WORLD_W, viewH / WORLD_H);
  if (overview) return fill;
  return Math.max(MAP_ZOOM, fill);
}

// Ease the camera toward the hero, ignoring small moves inside the center deadzone
export function tickFollowCamera(
  camera: FollowCamera,
  targetX: number,
  targetY: number,
  viewW: number,
  viewH: number,
  dt: number,
): void {
  camera.scale = cartoonScale(viewW, viewH, camera.overview);
  const wantX = targetX + camera.dragX;
  const wantY = targetY + camera.dragY;
  const dx = wantX - camera.x;
  const dy = wantY - camera.y;
  const dist = Math.hypot(dx, dy);
  const dead = camera.overview ? 0 : 42 / camera.scale;
  if (dist > dead) {
    const alpha = 1 - Math.exp(-5 * dt);
    const pull = (dist - dead) / dist;
    camera.x += dx * pull * alpha;
    camera.y += dy * pull * alpha;
  }
  clampCamera(camera, viewW, viewH);
}

// Keep the camera window strictly inside the 1280×720 painted town
export function clampCamera(camera: FollowCamera, viewW: number, viewH: number): void {
  const halfW = viewW / (2 * camera.scale);
  const halfH = viewH / (2 * camera.scale);
  const minX = halfW;
  const maxX = WORLD_W - halfW;
  const minY = halfH;
  const maxY = WORLD_H - halfH;
  camera.x = maxX < minX ? WORLD_W / 2 : clamp(camera.x, minX, maxX);
  camera.y = maxY < minY ? WORLD_H / 2 : clamp(camera.y, minY, maxY);
  camera.x = clamp(camera.x, 0, WORLD_W);
  camera.y = clamp(camera.y, 0, WORLD_H);
}

// Top-left of the camera window in world pixels
export function cameraOrigin(camera: FollowCamera, viewW: number, viewH: number): { x: number; y: number } {
  return {
    x: camera.x - viewW / (2 * camera.scale),
    y: camera.y - viewH / (2 * camera.scale),
  };
}
