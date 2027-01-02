// Shared figurine facing, walk frames, reactions, and asset URLs for every hero


export const FIG_DIRS = ["s", "se", "e", "ne", "n", "nw", "w", "sw"] as const;
export type FigDir = (typeof FIG_DIRS)[number];

export const FIG_HEROES = ["guojing", "huangrong", "yangguo", "linghuchong", "zhangwuji", "weixiaobao", "dongfang"] as const;
export type FigHero = (typeof FIG_HEROES)[number];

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
const FIG_STILL_HEIGHT: Record<FigHero, Record<FigDir, number>> = {
  guojing: { s: 429, se: 429, e: 422, ne: 424, n: 420, nw: 420, w: 422, sw: 423 },
  huangrong: { s: 425, se: 425, e: 425, ne: 425, n: 425, nw: 425, w: 425, sw: 425 },
  yangguo: { s: 431, se: 431, e: 431, ne: 431, n: 431, nw: 431, w: 431, sw: 431 },
  linghuchong: { s: 431, se: 431, e: 431, ne: 431, n: 431, nw: 431, w: 431, sw: 431 },
  zhangwuji: { s: 432, se: 431, e: 431, ne: 431, n: 431, nw: 431, w: 431, sw: 431 },
  weixiaobao: { s: 428, se: 431, e: 422, ne: 424, n: 418, nw: 419, w: 422, sw: 429 },
  dongfang: { s: 429, se: 433, e: 426, ne: 423, n: 425, nw: 423, w: 426, sw: 434 },
};
// Median visible walk height per direction, so bounce stays in the cycle
const FIG_WALK_HEIGHT: Record<FigHero, Record<FigDir, number>> = {
  guojing: { s: 418.5, se: 421, e: 416.5, ne: 420.5, n: 420.5, nw: 420.5, w: 416.5, sw: 421 },
  huangrong: { s: 419.5, se: 420.5, e: 417.5, ne: 418, n: 419.5, nw: 418, w: 417.5, sw: 420.5 },
  yangguo: { s: 427.5, se: 427.5, e: 421, ne: 428, n: 427.5, nw: 428, w: 421, sw: 427.5 },
  linghuchong: { s: 429, se: 429, e: 429, ne: 429, n: 429.5, nw: 429, w: 429, sw: 429 },
  zhangwuji: { s: 429, se: 429, e: 429, ne: 429, n: 428.5, nw: 429, w: 429, sw: 429 },
  weixiaobao: { s: 423, se: 426.5, e: 409.5, ne: 410.5, n: 413.5, nw: 410.5, w: 409.5, sw: 426.5 },
  dongfang: { s: 423.5, se: 426.5, e: 421.5, ne: 419, n: 419.5, nw: 419, w: 421.5, sw: 426.5 },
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

// True when this board figure has a full figurine sprite set
export function hasFigurine(heroId: string): heroId is FigHero {
  return (FIG_HEROES as readonly string[]).includes(heroId);
}

// Keep only heroes that have figurine sprites
export function figurineHeroes(heroIds: readonly string[]): FigHero[] {
  return [...new Set(heroIds.filter(hasFigurine))];
}

// Public URL for one figurine still, walk, or reaction frame
export function figurineUrl(file: string): string {
  return "/assets/heroes/figurine/" + file;
}

// Standing stills for the heroes in this match
export function figurineStillUrls(heroIds: readonly string[] = FIG_HEROES): string[] {
  return figurineHeroes(heroIds).flatMap((heroId) => FIG_DIRS.map((dir) => figurineUrl(heroId + "-fig-" + dir + ".webp")));
}

// Eight-direction walk frames for the heroes in this match
export function figurineWalkUrls(heroIds: readonly string[] = FIG_HEROES): string[] {
  return figurineHeroes(heroIds).flatMap((heroId) => FIG_DIRS.flatMap((dir) => Array.from({ length: FIG_WALK_FRAMES }, (_, i) => figurineUrl(heroId + "-walk-" + dir + "-" + i + ".webp"))));
}

export const FIG_REACTS = ["buy", "upgrade", "payrent", "collect", "trap", "card"] as const;
export type FigReact = (typeof FIG_REACTS)[number];
export const FIG_REACT_FPS = 12;
export const FIG_REACT_FRAMES = 16;
export const FIG_REACT_SEC = FIG_REACT_FRAMES / FIG_REACT_FPS;

// Front-facing reaction frames for the heroes in this match
export function figurineReactUrls(heroIds: readonly string[] = FIG_HEROES): string[] {
  return figurineHeroes(heroIds).flatMap((heroId) => FIG_REACTS.flatMap((kind) => Array.from({ length: FIG_REACT_FRAMES }, (_, i) => figurineUrl(heroId + "-react-" + kind + "-" + String(i).padStart(2, "0") + ".webp"))));
}

// Every figurine file the board may draw for one hero
export function figurineAssetUrls(heroId: FigHero = "guojing"): string[] {
  return [...figurineStillUrls([heroId]), ...figurineWalkUrls([heroId]), ...figurineReactUrls([heroId])];
}

// Every figurine file for the full cast
export function figurineAllAssetUrls(): string[] {
  return FIG_HEROES.flatMap((heroId) => figurineAssetUrls(heroId));
}

const reacts = new Map<string, { kind: FigReact; started: number }>();

// Start one front-facing reaction for this hero; a later event replaces the current clip
export function beginFigurineReact(heroId: string, kind: FigReact, time: number): void {
  reacts.set(heroId, { kind, started: time });
}

// Drop one hero's reaction so the directional still can return
export function clearFigurineReact(heroId?: string): void {
  if (heroId) reacts.delete(heroId);
  else reacts.clear();
}

// Heroes whose reaction clip is still playing
export function activeFigurineReacts(): string[] {
  return [...reacts.keys()];
}

// Reaction kind still playing for each hero
export function activeFigurineReactKinds(): Record<string, FigReact> {
  return Object.fromEntries([...reacts.entries()].map(([heroId, react]) => [heroId, react.kind]));
}

// Current reaction frame for one hero, or null once the 12 fps clip has finished
export function figurineReactPick(heroId: string, time: number): { kind: FigReact; url: string; stillUrl: string; frame: number } | null {
  if (!hasFigurine(heroId)) return null;
  const react = reacts.get(heroId);
  if (!react) return null;
  const elapsed = time - react.started;
  if (elapsed >= FIG_REACT_SEC) {
    reacts.delete(heroId);
    return null;
  }
  const frame = Math.min(FIG_REACT_FRAMES - 1, Math.max(0, Math.floor(elapsed * FIG_REACT_FPS)));
  return {
    kind: react.kind,
    frame,
    url: figurineUrl(heroId + "-react-" + react.kind + "-" + String(frame).padStart(2, "0") + ".webp"),
    stillUrl: figurineUrl(heroId + "-fig-s.webp"),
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
export function figurineWalkScale(dir: FigDir, heroId: FigHero = "guojing"): number {
  return FIG_STILL_HEIGHT[heroId][dir] / FIG_WALK_HEIGHT[heroId][dir];
}

// Choose the still or 8-way walk frame for one hero pose
export function pickFigurine(heroId: string, rel: number, walking: boolean, time: number, lastDir: FigDir | undefined): FigurinePick {
  const hero = hasFigurine(heroId) ? heroId : "guojing";
  const dir = figurineDir(rel, lastDir);
  const stillUrl = figurineUrl(hero + "-fig-" + dir + ".webp");
  if (walking) {
    const frame = figurineWalkFrame(time);
    return {
      dir,
      url: figurineUrl(hero + "-walk-" + dir + "-" + frame + ".webp"),
      stillUrl,
      flip: false,
      walk: true,
      bob: 0,
      scale: figurineWalkScale(dir, hero),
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
