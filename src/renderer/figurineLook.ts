// Shared 郭靖 figurine facing, walk frames, and asset URLs for the 3D town and the flat fallback

export const FIG_DIRS = ["s", "se", "e", "ne", "n", "nw", "w", "sw"] as const;
export type FigDir = (typeof FIG_DIRS)[number];

export const FIG_CANVAS = 512;
export const FIG_ANCHOR_X = 256;
export const FIG_ANCHOR_Y = 461;
export const FIG_WALK_FPS = 10;
export const FIG_WALK_FRAMES = 8;
// Measured crown-to-sole heights of the standing stills
export const FIG_STILL_PX = 427;
// On-board body height in town units; other heroes stand at 100
export const FIG_BODY = 108;

// Visible still height and mean walk-cycle height, used to keep walking and standing the same size
const FIG_STILL_H: Record<FigDir, number> = { s: 432, se: 431, e: 424, ne: 426, n: 422, nw: 422, w: 424, sw: 426 };
const FIG_WALK_H: Record<FigDir, number> = { s: 423.75, se: 423.38, e: 421.5, ne: 422.75, n: 423.38, nw: 422.75, w: 421.5, sw: 423.38 };

export interface FigurinePick {
  dir: FigDir;
  url: string;
  walk: boolean;
  bob: number;
  scale: number;
}

// Public URL for one figurine still or walk frame
export function figurineUrl(file: string): string {
  return "/assets/heroes/figurine/" + file;
}

// Standing stills needed on first load
export function figurineStillUrls(): string[] {
  return FIG_DIRS.map((dir) => figurineUrl("guojing-fig-" + dir + ".webp"));
}

// Eight walk frames for every direction, loaded after the board opens
export function figurineWalkUrls(): string[] {
  return FIG_DIRS.flatMap((dir) => Array.from({ length: FIG_WALK_FRAMES }, (_, i) => figurineUrl("guojing-walk-" + dir + "-" + i + ".webp")));
}

// Every figurine file the board may draw for 郭靖
export function figurineAssetUrls(): string[] {
  return [...figurineStillUrls(), ...figurineWalkUrls()];
}

// True once the document load event has fired, so walk fetches cannot stall first paint
export function figurinePageReady(): boolean {
  return typeof document === "undefined" || document.readyState === "complete";
}

// Run work after the page load event; walk frames wait for this so navigation can finish
export function whenFigurinePageReady(then: () => void): void {
  if (figurinePageReady()) then();
  else window.addEventListener("load", then, { once: true });
}

// Wrap an angle into (-π, π]
function wrapAngle(angle: number): number {
  let d = angle % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// 8-way still from heading relative to the camera; 0 looks toward the viewer
export function figurineDir(rel: number, last?: FigDir): FigDir {
  const step = Math.PI / 4;
  if (last) {
    const center = FIG_DIRS.indexOf(last) * step;
    if (Math.abs(wrapAngle(rel - center)) < step * 0.5 + 0.12) return last;
  }
  const oct = ((Math.round(rel / step) % 8) + 8) % 8;
  return FIG_DIRS[oct]!;
}

// Walk-cycle index at about 10 fps
export function figurineWalkFrame(time: number): number {
  return Math.floor(time * FIG_WALK_FPS) % FIG_WALK_FRAMES;
}

// Scale a walk cycle so its mean height matches the standing still of the same direction
export function figurineWalkScale(dir: FigDir): number {
  return FIG_STILL_H[dir] / FIG_WALK_H[dir];
}

// Choose the still or walk frame for one pose; every direction has its own art
export function pickFigurine(rel: number, walking: boolean, time: number, lastDir?: FigDir): FigurinePick {
  const dir = figurineDir(rel, lastDir);
  if (walking) {
    const frame = figurineWalkFrame(time);
    return {
      dir,
      url: figurineUrl("guojing-walk-" + dir + "-" + frame + ".webp"),
      walk: true,
      bob: 0,
      scale: figurineWalkScale(dir),
    };
  }
  return {
    dir,
    url: figurineUrl("guojing-fig-" + dir + ".webp"),
    walk: false,
    bob: 0,
    scale: 1,
  };
}
