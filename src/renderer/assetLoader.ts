import type { HeroId } from "../engine/types.ts";

export type BuildingKey = "lv1_inn" | "lv2_dojo" | "lv3_bank" | "lv4_hq";

const HERO_IDS: HeroId[] = ["guojing", "huangrong", "yangguo", "linghuchong", "weixiaobao", "zhangwuji", "dongfang"];
const BUILDING_KEYS: BuildingKey[] = ["lv1_inn", "lv2_dojo", "lv3_bank", "lv4_hq"];

const images = new Map<string, HTMLImageElement>();
const failed = new Set<string>();
let preloadPromise: Promise<void> | null = null;

// Public URL for a hero full-body standee
export function standeeUrl(heroId: HeroId): string {
  return "/assets/heroes/" + heroId + ".webp";
}

// Public URL for a hero upper-body portrait
export function portraitUrl(heroId: HeroId): string {
  return "/assets/heroes/" + heroId + "-portrait.webp";
}

// Public URL for a building tier sprite
export function buildingUrl(level: number): string | null {
  if (level === 1) return "/assets/buildings/lv1_inn.webp";
  if (level === 2) return "/assets/buildings/lv2_dojo.webp";
  if (level === 3) return "/assets/buildings/lv3_bank.webp";
  if (level >= 4) return "/assets/buildings/lv4_hq.webp";
  return null;
}

// Public URL for the painted board centerpiece
export function centerpieceUrl(): string {
  return "/assets/board/centerpiece.webp";
}

// Load one image and remember success or failure
function loadOne(url: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      images.set(url, img);
      resolve();
    };
    img.onerror = () => {
      failed.add(url);
      resolve();
    };
    img.src = url;
  });
}

// Preload the whole WebP kit once for the session
export function preloadAssets(): Promise<void> {
  if (preloadPromise) return preloadPromise;
  const urls = [
    centerpieceUrl(),
    ...HERO_IDS.flatMap((id) => [standeeUrl(id), portraitUrl(id)]),
    ...BUILDING_KEYS.map((key) => "/assets/buildings/" + key + ".webp"),
  ];
  preloadPromise = Promise.all(urls.map(loadOne)).then(() => undefined);
  return preloadPromise;
}

// Return a decoded image, or null when it failed or is still loading
export function getImage(url: string): HTMLImageElement | null {
  if (failed.has(url)) return null;
  const img = images.get(url);
  if (!img || !img.complete || img.naturalWidth === 0) return null;
  return img;
}

// True when this URL already failed and the SVG fallback should show
export function imageFailed(url: string): boolean {
  return failed.has(url);
}

// Mark a URL failed after a DOM image error
export function markImageFailed(url: string): void {
  failed.add(url);
  images.delete(url);
}

// Loaded standee sprite, if available
export function getStandee(heroId: HeroId): HTMLImageElement | null {
  return getImage(standeeUrl(heroId));
}

// Loaded portrait sprite, if available
export function getPortrait(heroId: HeroId): HTMLImageElement | null {
  return getImage(portraitUrl(heroId));
}

// Loaded building sprite for a property level
export function getBuilding(level: number): HTMLImageElement | null {
  const url = buildingUrl(level);
  return url ? getImage(url) : null;
}

// Loaded centerpiece painting
export function getCenterpiece(): HTMLImageElement | null {
  return getImage(centerpieceUrl());
}
