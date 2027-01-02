// Shared 郭靖 figurine facing, walk frames, and asset URLs for the 3D town and the flat fallback

export const FIG_DIRS = ["s", "se", "e", "ne", "n", "nw", "w", "sw"] as const;
export type FigDir = (typeof FIG_DIRS)[number];

export const FIG_CANVAS = 512;
export const FIG_ANCHOR_X = 256;
export const FIG_ANCHOR_Y = 461;
export const FIG_WALK_FPS = 10;
export const FIG_WALK_FRAMES = 6;
// Measured crown-to-sole heights; walk frames are drawn a little taller than the stills
export const FIG_STILL_PX = 427;
export const FIG_WALK_PX = 432;
export const FIG_WALK_SCALE = FIG_STILL_PX / FIG_WALK_PX;
// On-board body height in town units; other heroes stand at 100
export const FIG_BODY = 108;

export interface FigurinePick {
  dir: FigDir;
  url: string;
  flip: boolean;
  walk: boolean;
  bob: number;
  scale: number;
}

// Public URL for one figurine still or walk frame
export function figurineUrl(file: string): string {
  return "/assets/heroes/figurine/" + file;
}

// Every figurine file the board may draw for 郭靖
export function figurineAssetUrls(): string[] {
  return [
    ...FIG_DIRS.map((dir) => figurineUrl("guojing-fig-" + dir + ".webp")),
    ...Array.from({ length: FIG_WALK_FRAMES }, (_, i) => figurineUrl("guojing-walk-s-" + i + ".webp")),
  ];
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

// Keep a walk facing away until it clearly turns back toward the viewer
export function figurineAway(toward: number, wasAway: boolean): boolean {
  if (toward < -0.28) return true;
  if (toward > -0.08) return false;
  return wasAway;
}

// Walk-cycle index at about 10 fps
export function figurineWalkFrame(time: number): number {
  return Math.floor(time * FIG_WALK_FPS) % FIG_WALK_FRAMES;
}

// Choose the still, walk frame, mirror, and bob for one pose
export function pickFigurine(rel: number, walking: boolean, time: number, lastDir: FigDir | undefined, wasAway: boolean): FigurinePick & { away: boolean } {
  const dir = figurineDir(rel, lastDir);
  const toward = Math.cos(rel);
  const across = Math.sin(rel);
  const away = walking && figurineAway(toward, wasAway);
  if (walking && !away) {
    const frame = figurineWalkFrame(time);
    return {
      dir,
      url: figurineUrl("guojing-walk-s-" + frame + ".webp"),
      flip: across < 0,
      walk: true,
      bob: 0,
      scale: FIG_WALK_SCALE,
      away: false,
    };
  }
  const back: FigDir = dir === "n" || dir === "ne" || dir === "nw" ? dir : toward < 0 ? (across >= 0 ? "ne" : "nw") : dir;
  const stand = away ? back : dir;
  return {
    dir: stand,
    url: figurineUrl("guojing-fig-" + stand + ".webp"),
    flip: false,
    walk: false,
    bob: away ? Math.abs(Math.sin(time * FIG_WALK_FPS * Math.PI)) * 3.2 : 0,
    scale: 1,
    away,
  };
}
