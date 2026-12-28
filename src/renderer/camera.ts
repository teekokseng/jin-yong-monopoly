import { MAP_ZOOM, WORLD_H, WORLD_W, clamp } from "../world/tilemap.ts";

export interface FollowCamera {
  x: number;
  y: number;
  scale: number;
  overview: boolean;
  dragX: number;
  dragY: number;
}

const DEADZONE_PX = 72;
const DAMPING = 7;
const MAX_PAN = 900;

// Fresh follow camera parked on the opening tile at the play zoom
export function makeFollowCamera(targetX: number, targetY: number): FollowCamera {
  return { x: targetX, y: targetY, scale: MAP_ZOOM, overview: false, dragX: 0, dragY: 0 };
}

// Play zoom stays at 1.45×; panorama eases toward a full-town cover scale
export function cartoonScale(viewW: number, viewH: number, overview: boolean): number {
  const fill = Math.max(viewW / WORLD_W, viewH / WORLD_H);
  if (overview) return Math.max(1, fill);
  return Math.max(MAP_ZOOM, fill);
}

// Spec follow pan: 72px deadzone, exponential damping, and a clamped map window
export function updateCamera(
  cam: { x: number; y: number; zoom: number },
  focus: { x: number; y: number },
  mapW: number,
  mapH: number,
  viewW: number,
  viewH: number,
  dtSec: number,
  deadzonePx = 72,
): void {
  const halfW = viewW / (2 * cam.zoom);
  const halfH = viewH / (2 * cam.zoom);
  const minX = Math.min(halfW, mapW / 2);
  const maxX = Math.max(mapW - halfW, mapW / 2);
  const minY = Math.min(halfH, mapH / 2);
  const maxY = Math.max(mapH - halfH, mapH / 2);

  let desiredX = cam.x;
  let desiredY = cam.y;
  if (Math.abs(focus.x - cam.x) > deadzonePx) {
    desiredX = focus.x - Math.sign(focus.x - cam.x) * deadzonePx;
  }
  if (Math.abs(focus.y - cam.y) > deadzonePx) {
    desiredY = focus.y - Math.sign(focus.y - cam.y) * deadzonePx;
  }
  desiredX = Math.max(minX, Math.min(maxX, desiredX));
  desiredY = Math.max(minY, Math.min(maxY, desiredY));

  const step = Math.min(dtSec, 0.05);
  const alpha = 1 - Math.exp(-7 * step);
  const maxDelta = 900 * step;
  const dx = Math.max(-maxDelta, Math.min(maxDelta, (desiredX - cam.x) * alpha));
  const dy = Math.max(-maxDelta, Math.min(maxDelta, (desiredY - cam.y) * alpha));
  cam.x = Math.max(minX, Math.min(maxX, cam.x + dx));
  cam.y = Math.max(minY, Math.min(maxY, cam.y + dy));
}

// Damped follow with a center deadzone, a pan-speed cap, and no dark void
export function tickFollowCamera(
  camera: FollowCamera,
  targetX: number,
  targetY: number,
  viewW: number,
  viewH: number,
  dt: number,
): void {
  const step = Math.min(dt, 0.05);
  const wantScale = cartoonScale(viewW, viewH, camera.overview);
  const scaleAlpha = 1 - Math.exp(-step / 0.12);
  camera.scale += (wantScale - camera.scale) * scaleAlpha;

  const focusX = targetX + camera.dragX;
  const focusY = targetY + camera.dragY;
  const pan = { x: camera.x, y: camera.y, zoom: camera.scale };
  updateCamera(pan, { x: focusX, y: focusY }, WORLD_W, WORLD_H, viewW, viewH, step, camera.overview ? 0 : DEADZONE_PX);
  camera.x = pan.x;
  camera.y = pan.y;
  clampCamera(camera, viewW, viewH);
}

// Keep the camera window strictly inside the 1280×720 painted town
export function clampCamera(camera: FollowCamera, viewW: number, viewH: number): void {
  const halfW = viewW / (2 * camera.scale);
  const halfH = viewH / (2 * camera.scale);
  const minX = Math.min(halfW, WORLD_W / 2);
  const maxX = Math.max(WORLD_W - halfW, WORLD_W / 2);
  const minY = Math.min(halfH, WORLD_H / 2);
  const maxY = Math.max(WORLD_H - halfH, WORLD_H / 2);
  camera.x = clamp(camera.x, minX, maxX);
  camera.y = clamp(camera.y, minY, maxY);
}

// Top-left of the camera window in world pixels
export function cameraOrigin(camera: FollowCamera, viewW: number, viewH: number): { x: number; y: number } {
  return {
    x: camera.x - viewW / (2 * camera.scale),
    y: camera.y - viewH / (2 * camera.scale),
  };
}
