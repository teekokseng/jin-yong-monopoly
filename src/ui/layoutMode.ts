export type LayoutMode = "phone-portrait" | "phone-landscape" | "tablet" | "desktop";

export const TILE_SPAN = 63;

// Choose the HUD layout from the current viewport size
export function layoutModeOf(width: number, height: number): LayoutMode {
  if (height < 500 && width > height) return "phone-landscape";
  if (width < 600 && height >= width) return "phone-portrait";
  if (width < 1024 || height < 640) return "tablet";
  return "desktop";
}

// How many painted tiles should fit across the play camera
export function tilesAcross(mode: LayoutMode, width: number, height: number): number {
  if (mode === "phone-portrait") return 6;
  if (mode === "phone-landscape") return 9;
  if (mode === "tablet") return width >= height ? 9 : 7;
  return 0;
}

// Deadzone as a fraction of the short screen edge
export function deadzonePx(width: number, height: number): number {
  return Math.max(28, Math.min(width, height) * 0.12);
}

// True when the layout should use bottom sheets and thumb docks
export function isCompactLayout(mode: LayoutMode): boolean {
  return mode !== "desktop";
}
