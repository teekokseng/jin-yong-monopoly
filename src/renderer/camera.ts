import { MAP_ZOOM, WORLD_H, WORLD_W, clamp } from "../world/tilemap.ts";
import { CAMERA_PAD_PX, fitScaleForBox, playCameraScale, type FocusBox } from "../ui/layoutMode.ts";
import { hudInsetsFromRects, type HudAvoidRect, type HudInsets } from "../ui/hudAvoid.ts";

export type { HudAvoidRect, HudInsets } from "../ui/hudAvoid.ts";
export { hudInsetsFromRects } from "../ui/hudAvoid.ts";

export interface FollowCamera {
  x: number;
  y: number;
  scale: number;
  overview: boolean;
  dragX: number;
  dragY: number;
  tilesAcross: number;
  zoomMul: number;
  deadzone: number;
  idleSec: number;
  peeking: boolean;
  locked: boolean;
  flyT: number;
  flyDur: number;
  flyFromX: number;
  flyFromY: number;
  flyFromScale: number;
}

export type { FocusBox } from "../ui/layoutMode.ts";
export { fitScaleForBox, heroFocusBox, minPlayScale } from "../ui/layoutMode.ts";

const DAMPING = 7;
const MAX_PAN = 900;
const RECENTER_SEC = 1.5;

// Fresh follow camera parked on the opening tile at the play zoom
export function makeFollowCamera(targetX: number, targetY: number): FollowCamera {
  return {
    x: targetX,
    y: targetY,
    scale: MAP_ZOOM,
    overview: false,
    dragX: 0,
    dragY: 0,
    tilesAcross: 0,
    zoomMul: 1,
    deadzone: 72,
    idleSec: 0,
    peeking: false,
    locked: false,
    flyT: 0,
    flyDur: 0,
    flyFromX: targetX,
    flyFromY: targetY,
    flyFromScale: MAP_ZOOM,
  };
}

// Start a 0.4s fly from the current camera onto the next hero
export function beginCameraFly(camera: FollowCamera, duration = 0.4): void {
  camera.flyFromX = camera.x;
  camera.flyFromY = camera.y;
  camera.flyFromScale = camera.scale;
  camera.flyDur = duration;
  camera.flyT = duration;
}

// Cover scale that never shows a void around the painted town
export function coverScale(viewW: number, viewH: number): number {
  return Math.max(viewW / WORLD_W, viewH / WORLD_H);
}

// Play zoom from the visible-tile target, or the desktop 1.45× follow zoom
export function cartoonScale(viewW: number, viewH: number, overview: boolean, tilesAcross = 0, zoomMul = 1): number {
  const fill = coverScale(viewW, viewH);
  if (overview) return Math.max(fill, Math.min(1, fill * 1.02));
  if (tilesAcross > 0) return playCameraScale(viewW, viewH, tilesAcross, zoomMul);
  return Math.max(fill, MAP_ZOOM * zoomMul);
}

// Spec follow pan: scaled deadzone, exponential damping, and a clamped map window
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
  const alpha = 1 - Math.exp(-DAMPING * step);
  const maxDelta = MAX_PAN * step;
  const dx = Math.max(-maxDelta, Math.min(maxDelta, (desiredX - cam.x) * alpha));
  const dy = Math.max(-maxDelta, Math.min(maxDelta, (desiredY - cam.y) * alpha));
  cam.x = Math.max(minX, Math.min(maxX, cam.x + dx));
  cam.y = Math.max(minY, Math.min(maxY, cam.y + dy));
}

// Ease a peeked camera back onto the walking hero after a short idle
function recenterPeek(camera: FollowCamera, dt: number): void {
  if (camera.peeking || camera.locked) {
    camera.idleSec = 0;
    return;
  }
  camera.idleSec += dt;
  if (camera.idleSec < RECENTER_SEC) return;
  const ease = 1 - Math.exp(-dt / 0.22);
  camera.dragX += (0 - camera.dragX) * ease;
  camera.dragY += (0 - camera.dragY) * ease;
  camera.zoomMul += (1 - camera.zoomMul) * ease;
  if (Math.abs(camera.dragX) < 0.4) camera.dragX = 0;
  if (Math.abs(camera.dragY) < 0.4) camera.dragY = 0;
  if (Math.abs(camera.zoomMul - 1) < 0.01) camera.zoomMul = 1;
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
  recenterPeek(camera, step);
  const wantScale = cartoonScale(viewW, viewH, camera.overview, camera.tilesAcross, camera.zoomMul);
  const scaleAlpha = 1 - Math.exp(-step / 0.12);
  camera.scale += (wantScale - camera.scale) * scaleAlpha;

  const focusX = targetX + camera.dragX;
  const focusY = targetY + camera.dragY;
  const pan = { x: camera.x, y: camera.y, zoom: camera.scale };
  const deadzone = camera.overview ? 0 : camera.deadzone / Math.max(0.4, camera.scale);
  updateCamera(pan, { x: focusX, y: focusY }, WORLD_W, WORLD_H, viewW, viewH, step, deadzone);
  camera.x = pan.x;
  camera.y = pan.y;
  clampCamera(camera, viewW, viewH);
}

// Follow the hero at the median-spacing play scale, or pull back for overview
export function tickBoxCamera(
  camera: FollowCamera,
  box: FocusBox,
  viewW: number,
  viewH: number,
  insets: HudInsets,
  dt: number,
): void {
  const step = Math.min(dt, 0.05);
  recenterPeek(camera, step);
  const play = cartoonScale(viewW, viewH, false, camera.tilesAcross, camera.zoomMul);
  const wantScale = camera.overview
    ? cartoonScale(viewW, viewH, true, camera.tilesAcross, camera.zoomMul)
    : fitScaleForBox(box, viewW, viewH, insets, play);
  const scaleAlpha = 1 - Math.exp(-step / 0.12);
  camera.scale += (wantScale - camera.scale) * scaleAlpha;

  const cx = (box.minX + box.maxX) / 2 + camera.dragX;
  const cy = (box.minY + box.maxY) / 2 + camera.dragY;
  const shiftX = (insets.left - insets.right) / 2;
  const shiftY = (insets.top - insets.bottom) / 2;
  const targetX = camera.overview ? WORLD_W / 2 : cx - shiftX / Math.max(0.4, camera.scale);
  const targetY = camera.overview ? WORLD_H / 2 : cy - shiftY / Math.max(0.4, camera.scale);
  const pan = { x: camera.x, y: camera.y, zoom: camera.scale };
  updateCamera(pan, { x: targetX, y: targetY }, WORLD_W, WORLD_H, viewW, viewH, step, 0);
  camera.x = pan.x;
  camera.y = pan.y;

  if (camera.flyT > 0 && camera.flyDur > 0) {
    camera.flyT = Math.max(0, camera.flyT - step);
    const u = 1 - camera.flyT / camera.flyDur;
    const e = u * u * (3 - 2 * u);
    camera.x = camera.flyFromX + (camera.x - camera.flyFromX) * e;
    camera.y = camera.flyFromY + (camera.y - camera.flyFromY) * e;
    camera.scale = camera.flyFromScale + (camera.scale - camera.flyFromScale) * e;
  }
  clampCamera(camera, viewW, viewH);
  if (!camera.overview && camera.flyT <= 0) keepBoxInView(camera, box, viewW, viewH, insets);
  if (!camera.overview) keepHeadBelowStrip(camera, box, viewW, viewH, insets);
}

// Keep the drawn hero head at least 16px below the top strip, even past the map edge
export function keepHeadBelowStrip(
  camera: FollowCamera,
  box: FocusBox,
  viewW: number,
  viewH: number,
  insets: HudInsets,
): void {
  const scale = Math.max(0.4, camera.scale);
  const origin = cameraOrigin(camera, viewW, viewH);
  const headScreen = (box.minY - origin.y) * scale;
  const clear = Math.max(insets.top, 0) + 16;
  if (headScreen < clear) camera.y -= (clear - headScreen) / scale;
}

// Nudge the camera so the padded focus box stays inside the visible canvas
export function keepBoxInView(
  camera: FollowCamera,
  box: FocusBox,
  viewW: number,
  viewH: number,
  insets: HudInsets,
): void {
  const scale = Math.max(0.4, camera.scale);
  const origin = cameraOrigin(camera, viewW, viewH);
  const left = insets.left + CAMERA_PAD_PX;
  const right = viewW - insets.right - CAMERA_PAD_PX;
  const top = insets.top + CAMERA_PAD_PX;
  const bottom = viewH - insets.bottom - CAMERA_PAD_PX;
  const boxLeft = (box.minX - origin.x) * scale;
  const boxRight = (box.maxX - origin.x) * scale;
  const boxTop = (box.minY - origin.y) * scale;
  const boxBottom = (box.maxY - origin.y) * scale;
  if (boxRight - boxLeft <= right - left) {
    if (boxLeft < left) camera.x += (boxLeft - left) / scale;
    else if (boxRight > right) camera.x += (boxRight - right) / scale;
  }
  if (boxBottom - boxTop <= bottom - top) {
    if (boxTop < top) camera.y += (boxTop - top) / scale;
    else if (boxBottom > bottom) camera.y += (boxBottom - bottom) / scale;
  }
  clampCamera(camera, viewW, viewH);
  const settled = cameraOrigin(camera, viewW, viewH);
  const clearLeft = (box.minX - settled.x) * scale;
  const clearRight = (box.maxX - settled.x) * scale;
  const clearTop = (box.minY - settled.y) * scale;
  const clearBottom = (box.maxY - settled.y) * scale;
  if (clearRight - clearLeft <= right - left) {
    if (clearLeft < left) camera.x += (clearLeft - left) / scale;
    else if (clearRight > right) camera.x += (clearRight - right) / scale;
  }
  if (clearBottom - clearTop <= bottom - top) {
    if (clearTop < top) camera.y += (clearTop - top) / scale;
    else if (clearBottom > bottom) camera.y += (clearBottom - bottom) / scale;
  }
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

// Shift follow so the hero sits in the clear area beside floating controls
export function applyHudAvoid(
  camera: FollowCamera,
  focusX: number,
  focusY: number,
  viewW: number,
  viewH: number,
  canvas: HudAvoidRect,
  avoid: HudAvoidRect[],
): void {
  if (camera.overview || avoid.length === 0) {
    clampCamera(camera, viewW, viewH);
    return;
  }
  const insets = hudInsetsFromRects(canvas, avoid);
  const shiftX = (insets.left - insets.right) / 2;
  const shiftY = (insets.top - insets.bottom) / 2;
  camera.x = focusX + camera.dragX - shiftX / Math.max(0.4, camera.scale);
  camera.y = focusY + camera.dragY - shiftY / Math.max(0.4, camera.scale);
  clampCamera(camera, viewW, viewH);
}

// Top-left of the camera window in world pixels
export function cameraOrigin(camera: FollowCamera, viewW: number, viewH: number): { x: number; y: number } {
  return {
    x: camera.x - viewW / (2 * camera.scale),
    y: camera.y - viewH / (2 * camera.scale),
  };
}

// Shift the peek offset by a screen drag, clamped so the town stays in view
export function panCamera(camera: FollowCamera, dx: number, dy: number): void {
  if (camera.locked && camera.overview) return;
  camera.dragX -= dx / Math.max(0.4, camera.scale);
  camera.dragY -= dy / Math.max(0.4, camera.scale);
  camera.dragX = clamp(camera.dragX, -900, 900);
  camera.dragY = clamp(camera.dragY, -900, 900);
  camera.idleSec = 0;
}

// Apply a temporary pinch zoom around the current play scale
export function pinchCamera(camera: FollowCamera, nextMul: number): void {
  if (camera.locked && camera.overview) return;
  camera.zoomMul = clamp(nextMul, 0.72, 1.85);
  camera.idleSec = 0;
}
