export type LayoutMode = "phone-portrait" | "phone-landscape" | "tablet" | "desktop";

export let TILE_SPAN = 58.31;
export const SPRITE_REF_SPACING = 58;
export const HERO_DRAW_PX = 78;
export let SPRITE_SCALE = 1;
export const TOP_STRIP_PX = 40;
export const MIN_TILE_PX = 44;
export const PLAY_TILE_PX = 72;
export const CAMERA_PAD_PX = 16;
export const PORTRAIT_STOP_GAP_MIN = 70;
export const PORTRAIT_STOP_GAP_MAX = 95;
export const PORTRAIT_STOP_GAP_TARGET = 90;
export const LANDSCAPE_STOP_GAP_MIN = 90;
export const PROMPT_HERO_GAP_PX = 24;
export let WORLD_W = 1280;
export let WORLD_H = 720;

// Match the camera floor to the active painted board
export function setLayoutWorld(width: number, height: number, tileSpan = TILE_SPAN, spriteScale = SPRITE_SCALE): void {
  WORLD_W = width;
  WORLD_H = height;
  TILE_SPAN = tileSpan;
  SPRITE_SCALE = spriteScale;
}

// Map-space sprite size. v3 stays at the Pass 13 pixel sizes.
export function mapSpriteScale(): number {
  return SPRITE_SCALE;
}

// Scale a Pass 13 map pixel onto the active board
export function mapPx(size: number): number {
  return size * mapSpriteScale();
}

// On-screen distance between neighbouring stops at the given camera scale
export function neighborStopGapPx(scale: number): number {
  return scale * TILE_SPAN;
}

// Play scale in CSS px per board unit, never smaller than the cover scale
export function playCameraScale(viewW: number, viewH: number, tilesAcross: number, zoomMul = 1): number {
  const fill = Math.max(viewW / WORLD_W, viewH / WORLD_H);
  if (tilesAcross <= 0) return Math.max(fill, 1.45 * zoomMul);
  let scale = Math.max(fill, viewW / (tilesAcross * TILE_SPAN));
  const portrait = tilesAcross <= 6;
  if (portrait) {
    const minScale = PORTRAIT_STOP_GAP_MIN / TILE_SPAN;
    const maxScale = PORTRAIT_STOP_GAP_MAX / TILE_SPAN;
    const target = PORTRAIT_STOP_GAP_TARGET / TILE_SPAN;
    if (scale < target) scale = target;
    if (fill * TILE_SPAN <= PORTRAIT_STOP_GAP_MAX) scale = Math.min(maxScale, Math.max(minScale, scale));
    else scale = Math.max(scale, fill);
  } else if (scale * TILE_SPAN < LANDSCAPE_STOP_GAP_MIN) {
    scale = Math.max(scale, LANDSCAPE_STOP_GAP_MIN / TILE_SPAN);
  }
  return Math.max(fill, scale * zoomMul);
}

export interface FocusBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CameraInsets {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const HERO_SPRITE_U = 1.1;
export const HERO_HEAD_CLEAR_PX = 16;

// Drawn sprite height in board pixels: 1.1u, stretched by bounce, plus the hop arc
export function heroDrawnHeight(scaleY = 1, jumpZ = 0, bounce = 0): number {
  const unit = HERO_SPRITE_U * TILE_SPAN * mapSpriteScale();
  const sheet = HERO_DRAW_PX * mapSpriteScale() * 0.953;
  return Math.max(unit, sheet) * Math.max(1, scaleY) + Math.max(0, jumpZ) + Math.max(0, bounce);
}

// World y of the top of the drawn hero sprite
export function heroDrawnTop(y: number, scaleY = 1, jumpZ = 0, bounce = 0): number {
  return y - heroDrawnHeight(scaleY, jumpZ, bounce);
}

// Bounding box of the hero sprite, including the head, plus fork destination tiles
export function heroFocusBox(
  x: number,
  y: number,
  forks: Array<{ x: number; y: number }>,
  pose: { scaleY?: number; jumpZ?: number; bounce?: number } = {},
): FocusBox {
  const hero = HERO_DRAW_PX * mapSpriteScale();
  const half = hero * 0.55;
  const box: FocusBox = {
    minX: x - half,
    maxX: x + half,
    minY: heroDrawnTop(y, pose.scaleY ?? 1, pose.jumpZ ?? 0, pose.bounce ?? 0),
    maxY: y + 10,
  };
  for (const fork of forks) {
    box.minX = Math.min(box.minX, fork.x - 28);
    box.maxX = Math.max(box.maxX, fork.x + 28);
    box.minY = Math.min(box.minY, fork.y - 22);
    box.maxY = Math.max(box.maxY, fork.y + 20);
  }
  return box;
}

// Lowest play scale that still keeps tiles at 44 CSS px and covers the town
export function minPlayScale(viewW: number, viewH: number): number {
  return Math.max(viewW / WORLD_W, viewH / WORLD_H, MIN_TILE_PX / TILE_SPAN);
}

// Portrait floor that keeps neighbouring stops at least 70 CSS px apart
export function portraitMinPlayScale(viewW: number, viewH: number): number {
  return Math.max(minPlayScale(viewW, viewH), PORTRAIT_STOP_GAP_MIN / TILE_SPAN);
}

// Shared-tile fan stays inside the plate, at most 0.35 of the median spacing
export function shareFanOffset(slotX: number, slotY: number): { x: number; y: number } {
  const cap = TILE_SPAN * 0.35;
  const dist = Math.hypot(slotX, slotY);
  if (dist <= cap || dist === 0) return { x: slotX, y: slotY };
  const k = cap / dist;
  return { x: slotX * k, y: slotY * k };
}

// Symmetric fan around the plate centre, with no upward shift
export function shareFanSlot(count: number, index: number): { x: number; y: number } {
  if (count <= 1) return { x: 0, y: 0 };
  const reach = TILE_SPAN * 0.28;
  const slots =
    count === 2
      ? [{ x: -reach, y: 0 }, { x: reach, y: 0 }]
      : count === 3
        ? [{ x: -reach, y: 0 }, { x: 0, y: reach * 0.5 }, { x: reach, y: 0 }]
        : [
            { x: -reach, y: 0 },
            { x: -reach / 3, y: reach * 0.45 },
            { x: reach / 3, y: reach * 0.45 },
            { x: reach, y: 0 },
          ];
  const slot = slots[Math.min(Math.max(index, 0), slots.length - 1)]!;
  return shareFanOffset(slot.x, slot.y);
}

// Camera safe box keeps the hero head below the top strip plus 16px
export function cameraSafeInsets(insets: CameraInsets, stripPx = TOP_STRIP_PX): CameraInsets {
  return { ...insets, top: Math.max(insets.top, stripPx + CAMERA_PAD_PX) };
}

// Zoom out just enough for the focus box to sit inside the padded visible area
export function fitScaleForBox(box: FocusBox, viewW: number, viewH: number, insets: CameraInsets, playScale: number): number {
  const availW = Math.max(32, viewW - insets.left - insets.right - CAMERA_PAD_PX * 2);
  const availH = Math.max(32, viewH - insets.top - insets.bottom - CAMERA_PAD_PX * 2);
  const boxW = Math.max(8, box.maxX - box.minX);
  const boxH = Math.max(8, box.maxY - box.minY);
  const fit = Math.min(availW / boxW, availH / boxH);
  const portrait = viewH >= viewW && viewW < 600;
  const floor = portrait ? portraitMinPlayScale(viewW, viewH) : minPlayScale(viewW, viewH);
  return Math.max(floor, Math.min(playScale, fit));
}

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// Screen box of a stop plate under the current camera
export function stopScreenRect(
  worldX: number,
  worldY: number,
  cameraX: number,
  cameraY: number,
  scale: number,
  viewW: number,
  viewH: number,
): ScreenRect {
  const halfW = mapPx(28) * scale;
  const halfH = mapPx(18) * scale;
  const cx = (worldX - cameraX) * scale + viewW / 2;
  const cy = (worldY - cameraY) * scale + viewH / 2;
  return { left: cx - halfW, top: cy - halfH, right: cx + halfW, bottom: cy + halfH };
}

// True when the stop plate sits fully inside the HUD-safe canvas area
export function stopClearsHud(rect: ScreenRect, viewW: number, viewH: number, insets: CameraInsets): boolean {
  const slack = 0.01;
  return rect.left + slack >= insets.left && rect.right - slack <= viewW - insets.right && rect.top + slack >= insets.top && rect.bottom - slack <= viewH - insets.bottom;
}

// Choose the HUD layout from the current viewport size
export function layoutModeOf(width: number, height: number): LayoutMode {
  if (height < 500 && width > height) return "phone-landscape";
  if (width < 600 && height >= width) return "phone-portrait";
  if (width < 1024 || height < 640) return "tablet";
  return "desktop";
}

// How many painted tiles should fit across the play camera
export function tilesAcross(mode: LayoutMode, width: number, height: number): number {
  if (mode === "phone-portrait") return 5.5;
  if (mode === "phone-landscape") return 8.5;
  if (mode === "tablet") return width >= height ? 8.5 : 5.5;
  return 0;
}

// True when a measured dock still fits inside its own client box
export function dockFits(scrollHeight: number, clientHeight: number): boolean {
  return scrollHeight <= clientHeight;
}

// Deadzone as a fraction of the short screen edge
export function deadzonePx(width: number, height: number): number {
  return Math.max(28, Math.min(width, height) * 0.12);
}

// True when the layout should use bottom sheets and thumb docks
export function isCompactLayout(mode: LayoutMode): boolean {
  return mode !== "desktop";
}
