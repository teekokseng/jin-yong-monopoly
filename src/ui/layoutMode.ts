export type LayoutMode = "phone-portrait" | "phone-landscape" | "tablet" | "desktop";

export const TILE_SPAN = 63;
export const HERO_DRAW_PX = 78;
export const MIN_TILE_PX = 44;
export const PLAY_TILE_PX = 72;
export const CAMERA_PAD_PX = 16;
export const WORLD_W = 1280;
export const WORLD_H = 720;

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

// Bounding box of the hero sprite, including the head, plus fork destination tiles
export function heroFocusBox(x: number, y: number, forks: Array<{ x: number; y: number }>): FocusBox {
  const half = HERO_DRAW_PX * 0.55;
  const box: FocusBox = {
    minX: x - half,
    maxX: x + half,
    minY: y - 1.2 * HERO_DRAW_PX,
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

// Zoom out just enough for the focus box to sit inside the padded visible area
export function fitScaleForBox(box: FocusBox, viewW: number, viewH: number, insets: CameraInsets, playScale: number): number {
  const availW = Math.max(32, viewW - insets.left - insets.right - CAMERA_PAD_PX * 2);
  const availH = Math.max(32, viewH - insets.top - insets.bottom - CAMERA_PAD_PX * 2);
  const boxW = Math.max(8, box.maxX - box.minX);
  const boxH = Math.max(8, box.maxY - box.minY);
  const fit = Math.min(availW / boxW, availH / boxH);
  const floor = minPlayScale(viewW, viewH);
  return Math.max(floor, Math.min(playScale, fit));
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
