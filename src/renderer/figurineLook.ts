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

// Visible still height per direction, used to match the walk cycle
const FIG_STILL_HEIGHT: Record<FigDir, number> = {
  s: 429, se: 429, e: 422, ne: 424, n: 420, nw: 420, w: 422, sw: 423,
};
// Median visible walk height per direction, so bounce stays in the cycle
const FIG_WALK_HEIGHT: Record<FigDir, number> = {
  s: 418.5, se: 421, e: 416.5, ne: 420.5, n: 420.5, nw: 420.5, w: 416.5, sw: 421,
};

export interface FigurinePick {
  dir: FigDir;
  url: string;
  stillUrl: string;
  flip: boolean;
  walk: boolean;
  bob: number;
  scale: number;
}

// Public URL for one figurine still or walk frame
export function figurineUrl(file: string): string {
  return "/assets/heroes/figurine/" + file;
}

// Standing stills loaded with the rest of first paint
export function figurineStillUrls(): string[] {
  return FIG_DIRS.map((dir) => figurineUrl("guojing-fig-" + dir + ".webp"));
}

// Eight-direction walk frames, fetched after the match starts
export function figurineWalkUrls(): string[] {
  return FIG_DIRS.flatMap((dir) => Array.from({ length: FIG_WALK_FRAMES }, (_, i) => figurineUrl("guojing-walk-" + dir + "-" + i + ".webp")));
}

export const FIG_REACTS = ["buy", "upgrade", "payrent", "collect", "trap", "card"] as const;
export type FigReact = (typeof FIG_REACTS)[number];
export const FIG_REACT_FPS = 12;
export const FIG_REACT_FRAMES = 16;
export const FIG_REACT_SEC = FIG_REACT_FRAMES / FIG_REACT_FPS;

// Front-facing reaction frames, fetched after the match starts
export function figurineReactUrls(): string[] {
  return FIG_REACTS.flatMap((kind) => Array.from({ length: FIG_REACT_FRAMES }, (_, i) => figurineUrl("guojing-react-" + kind + "-" + String(i).padStart(2, "0") + ".webp")));
}

// Every figurine file the board may draw for 郭靖
export function figurineAssetUrls(): string[] {
  return [...figurineStillUrls(), ...figurineWalkUrls(), ...figurineReactUrls()];
}

let reactKind: FigReact | null = null;
let reactStarted = 0;

// Start one front-facing reaction; a later event replaces the current clip
export function beginFigurineReact(kind: FigReact, time: number): void {
  reactKind = kind;
  reactStarted = time;
}

// Drop the reaction so the directional still can return
export function clearFigurineReact(): void {
  reactKind = null;
}

// Current reaction frame, or null once the 12 fps clip has finished
export function figurineReactPick(time: number): { kind: FigReact; url: string; stillUrl: string; frame: number } | null {
  if (!reactKind) return null;
  const elapsed = time - reactStarted;
  if (elapsed >= FIG_REACT_SEC) {
    reactKind = null;
    return null;
  }
  const frame = Math.min(FIG_REACT_FRAMES - 1, Math.max(0, Math.floor(elapsed * FIG_REACT_FPS)));
  return {
    kind: reactKind,
    frame,
    url: figurineUrl("guojing-react-" + reactKind + "-" + String(frame).padStart(2, "0") + ".webp"),
    stillUrl: figurineUrl("guojing-fig-s.webp"),
  };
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

// Scale a walk cycle so its median height matches the standing still
export function figurineWalkScale(dir: FigDir): number {
  return FIG_STILL_HEIGHT[dir] / FIG_WALK_HEIGHT[dir];
}

// Choose the still or 8-way walk frame for one pose
export function pickFigurine(rel: number, walking: boolean, time: number, lastDir: FigDir | undefined): FigurinePick {
  const dir = figurineDir(rel, lastDir);
  const stillUrl = figurineUrl("guojing-fig-" + dir + ".webp");
  if (walking) {
    const frame = figurineWalkFrame(time);
    return {
      dir,
      url: figurineUrl("guojing-walk-" + dir + "-" + frame + ".webp"),
      stillUrl,
      flip: false,
      walk: true,
      bob: 0,
      scale: figurineWalkScale(dir),
    };
  }
  return {
    dir,
    url: stillUrl,
    stillUrl,
    flip: false,
    walk: false,
    bob: 0,
    scale: 1,
  };
}
