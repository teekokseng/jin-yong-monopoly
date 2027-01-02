import { boardFromSearch } from "../data/board.ts";
import type { HeroId, ItemId } from "../engine/types.ts";
import { figurineReactUrls, figurineStillUrls, figurineWalkUrls } from "./figurineLook.ts";
import { inlineAssetUrls, inlineItemUrl } from "../inlineAssets.ts";
import { xiangyangMapUrl } from "../world/tilemap.ts";
import { playerBuildingUrl as propertyBuildingUrl, propertyArtUrls } from "./buildingManifest.ts";

const HERO_IDS: HeroId[] = ["guojing", "huangrong", "yangguo", "linghuchong", "weixiaobao", "zhangwuji", "dongfang"];
const ITEM_IDS: ItemId[] = [
  "teleport",
  "fly_cloud",
  "clone_split",
  "reverse_rent",
  "roadblock",
  "time_bomb",
  "finger_snipe",
  "sleep_spell",
  "control_dice",
  "equalize_cash",
  "swap_pos",
  "demon_edict",
  "shrink_bone",
];

const NUMBERED_ITEM: Record<ItemId, string> = {
  control_dice: "item-01",
  fly_cloud: "item-02",
  clone_split: "item-03",
  teleport: "item-04",
  reverse_rent: "item-05",
  time_bomb: "item-06",
  roadblock: "item-07",
  swap_pos: "item-08",
  sleep_spell: "item-09",
  finger_snipe: "item-10",
  equalize_cash: "item-11",
  demon_edict: "item-12",
  shrink_bone: "item-04",
};

const UI_FILES = [
  "title-bg.webp",
  "title-plaque.webp",
  "hero-medallion-frame.webp",
  "hero-plinth.webp",
  "start-seal-btn.webp",
  "ribbon-jade.webp",
  "stamp-weakness.webp",
  "hud-plaque.webp",
  "hud-plaque-active.webp",
  "top-ribbon.webp",
  "dice-cup.webp",
  "deed-scroll.webp",
  "wax-seal-stamp.webp",
  "shop-counter.webp",
  "chest-closed.webp",
  "chest-open.webp",
  "minigame-stage.webp",
  "fork-arrow.webp",
  "badges/ingot.webp",
  "badges/safe.webp",
  "badges/deed.webp",
  "badges/bomb.webp",
  "badges/tiyunzong.webp",
  "badges/douzhuan.webp",
  "badges/sleep.webp",
  "badges/clone.webp",
];

const BOARD_FILES = [
  "town-map-v2.webp",
  "world-map-v2.webp",
  "tile-marker-property.webp",
  "tile-marker-shop.webp",
  "tile-marker-bank.webp",
  "tile-marker-shrine.webp",
  "tile-marker-trap.webp",
  "tile-marker-minigame.webp",
  "tile-marker-fork.webp",
  "tile-marker-heaven.webp",
  "fork-arrow.webp",
  "fork-arrow-glow.webp",
  "fork-arrow-active.webp",
  "pickup-scroll.webp",
  "pickup-silver-pouch.webp",
  "pickup-roadblock.webp",
  "pickup-bomb.webp",
  "building-lv0-plot.webp",
  "building-lv1-inn.webp",
  "building-lv2-dojo.webp",
  "building-lv3-bank.webp",
  "building-lv4-hq.webp",
  "building-lv5-statue.webp",
  "landmark-bank.webp",
  "landmark-evil-cave.webp",
  "landmark-heaven-gate.webp",
  "landmark-heaven-pavilion.webp",
  "landmark-minigame.webp",
  "landmark-shop.webp",
  "landmark-shrine.webp",
  "landmark-start-gate.webp",
  "landmark-trap.webp",
];

const ANIM_FILES = [
  "dust-impact-strip.webp",
  "yuanbao-spin-strip.webp",
  "status-overlays-sheet.webp",
  "chest-choreography-strip.webp",
  "skill-slash-fx-strip.webp",
  "idle-props-sheet.webp",
];

const images = new Map<string, HTMLImageElement>();
const failed = new Set<string>();
let preloadPromise: Promise<void> | null = null;

// Fallback plot pads copied from board-manifest.json until the live file loads
const PLOT_ANCHOR_FALLBACK: Record<string, { x: number; y: number }> = {
  M1: { x: 28.0, y: 76.67 },
  M2: { x: 42.0, y: 78.22 },
  M4: { x: 70.0, y: 76.22 },
  M5: { x: 80.01, y: 71.03 },
  M7: { x: 90.31, y: 41.57 },
  M8: { x: 89.45, y: 25.87 },
  M10: { x: 66.0, y: 8.67 },
  M12: { x: 38.0, y: 10.67 },
  M13: { x: 23.72, y: 12.24 },
  M15: { x: 7.62, y: 44.0 },
  M17: { x: 32.81, y: 53.37 },
  M19: { x: 68.0, y: 42.67 },
  M23: { x: 17.54, y: 63.71 },
  M24: { x: 56.99, y: 61.03 },
};

const plotAnchors = new Map<string, { x: number; y: number }>(Object.entries(PLOT_ANCHOR_FALLBACK));
const landmarkNodes = new Set<string>(["M0", "M3", "M6", "M9", "M11", "M14", "M16", "M18", "M20", "M21", "M22", "M25"]);

// Public URL for a hero full-body standee
export function standeeUrl(heroId: HeroId): string {
  return "/assets/heroes/" + heroId + ".webp";
}

// Locked silhouette for a secret hero before the cheat is entered
export function lockedStandeeUrl(heroId: HeroId): string {
  return heroId === "dongfang" ? "/assets/heroes/dongfang-locked.webp" : standeeUrl(heroId);
}

// Public URL for a hero upper-body portrait
export function portraitUrl(heroId: HeroId): string {
  return "/assets/heroes/" + heroId + "-portrait.webp";
}

// Runner-up mood face, same framing as the portrait
export function heroMoodUrl(heroId: HeroId, mood: "sad" | "angry"): string {
  return "/assets/heroes/moods/" + heroId + "-" + mood + ".webp";
}

// Red-curtain hero-select stage, portrait or landscape
export function curtainUrl(landscape: boolean): string {
  return landscape ? "/assets/ui/pass15/hero-select-curtain-landscape.webp" : "/assets/ui/pass15/hero-select-curtain-portrait.webp";
}

// Public URL for a building tier sprite
export function buildingUrl(level: number): string {
  if (level <= 1) return "/assets/buildings/lv1_inn.webp";
  if (level === 2) return "/assets/buildings/lv2_dojo.webp";
  if (level === 3) return "/assets/buildings/lv3_bank.webp";
  if (level === 4) return "/assets/buildings/lv4_hq.webp";
  return "/assets/buildings/lv5_statue.webp";
}

// Board building sprite including the empty plot
export function boardBuildingUrl(level: number): string {
  if (level <= 0) return "/assets/board/building-lv0-plot.webp";
  if (level === 1) return "/assets/board/building-lv1-inn.webp";
  if (level === 2) return "/assets/board/building-lv2-dojo.webp";
  if (level === 3) return "/assets/board/building-lv3-bank.webp";
  if (level === 4) return "/assets/board/building-lv4-hq.webp";
  return "/assets/board/building-lv5-statue.webp";
}

// Painted town map aligned to the 36-node graph
export function worldMapUrl(): string {
  return xiangyangMapUrl();
}

// Roaming 扫地僧 sprite
export function saodisengUrl(): string {
  return "/assets/npcs/saodiseng.webp";
}

const SHEET_HEROES: HeroId[] = ["guojing", "huangrong", "yangguo", "linghuchong"];

// True when this hero has a 4-direction walk and reaction sheet
export function hasHeroSheet(heroId: HeroId): boolean {
  return SHEET_HEROES.includes(heroId);
}

// 4-direction walk and reaction spritesheet for a board hero
export function heroSheetUrl(heroId: HeroId): string {
  return "/assets/heroes/" + heroId + "-spritesheet-4dir.webp";
}

// 郭靖 4-direction walk and reaction spritesheet
export function guojingSheetUrl(): string {
  return heroSheetUrl("guojing");
}

// Canonical named 秘籍 icon, inlined into the bundle
export function itemUrl(itemId: ItemId): string {
  return inlineItemUrl(itemId);
}

// Numbered UI-kit icon fallback
export function numberedItemUrl(itemId: ItemId): string {
  return "/assets/ui/items/" + NUMBERED_ITEM[itemId] + ".webp";
}

// Named UI-kit icon fallback, same inlined shop art
export function uiItemUrl(itemId: ItemId): string {
  return inlineItemUrl(itemId);
}

export function titleBgUrl(): string {
  return "/assets/ui/title-bg.webp";
}
export function titlePlaqueUrl(): string {
  return "/assets/ui/title-plaque.webp";
}
export function medallionFrameUrl(): string {
  return "/assets/ui/hero-medallion-frame.webp";
}
export function heroPlinthUrl(): string {
  return "/assets/ui/hero-plinth.webp";
}
export function startSealUrl(): string {
  return "/assets/ui/start-seal-btn.webp";
}
export function jadeRibbonUrl(): string {
  return "/assets/ui/ribbon-jade.webp";
}
export function weaknessStampUrl(): string {
  return "/assets/ui/stamp-weakness.webp";
}
export function hudPlaqueUrl(active: boolean): string {
  return active ? "/assets/ui/hud-plaque-active.webp" : "/assets/ui/hud-plaque.webp";
}
export function topRibbonUrl(): string {
  return "/assets/ui/top-ribbon.webp";
}
export function diceCupUrl(): string {
  return "/assets/ui/dice-cup.webp";
}
export function deedScrollUrl(): string {
  return "/assets/ui/deed-scroll.webp";
}
export function waxSealUrl(): string {
  return "/assets/ui/wax-seal-stamp.webp";
}
export function shopCounterUrl(): string {
  return "/assets/ui/shop-counter.webp";
}
export function chestClosedUrl(): string {
  return "/assets/ui/chest-closed.webp";
}
export function chestOpenUrl(): string {
  return "/assets/ui/chest-open.webp";
}
export function miniStageUrl(): string {
  if (typeof window !== "undefined" && window.innerHeight > window.innerWidth) {
    return "/assets/ui/minigame-stage-portrait.webp";
  }
  return "/assets/ui/minigame-stage.webp";
}

// Tiny blurred stand-in shown while the full mini-game stage loads
export function miniStageLqipUrl(): string {
  return "/assets/ui/minigame-stage-lqip.webp";
}

// Decode the 282-byte stage placeholder as soon as a match opens
export function preloadMiniLqip(): Promise<void> {
  return loadOne(miniStageLqipUrl());
}

// Start the full portrait or landscape stage on the turn before a mini-game
export function preloadMiniStage(): Promise<void> {
  return Promise.all([loadOne(miniStageLqipUrl()), loadOne(miniStageUrl())]).then(() => undefined);
}
export function badgeUrl(name: "ingot" | "safe" | "deed" | "bomb" | "tiyunzong" | "douzhuan" | "sleep" | "clone"): string {
  return "/assets/ui/badges/" + name + ".webp";
}
export function tileMarkerUrl(kind: string): string {
  return "/assets/board/tile-marker-" + kind + ".webp";
}
export function forkArrowUrl(active: boolean): string {
  return active ? "/assets/board/fork-arrow-active.webp" : "/assets/board/fork-arrow-glow.webp";
}
export function dustStripUrl(): string {
  return "/assets/animations/dust-impact-strip.webp";
}
export function yuanbaoStripUrl(): string {
  return "/assets/animations/yuanbao-spin-strip.webp";
}

const CONCURRENCY = 4;
const FIGURINE_CONCURRENCY = 10;
let activeLoads = 0;
let activeFigurineLoads = 0;
const loadQueue: Array<() => void> = [];
const figurineQueue: Array<() => void> = [];
const loading = new Map<string, Promise<void>>();

// Start the next queued image loads without exceeding four at once
function pumpLoads(): void {
  while (activeLoads < CONCURRENCY && loadQueue.length > 0) {
    const next = loadQueue.shift();
    next?.();
  }
}

// Start the next figurine loads on their own wider queue
function pumpFigurineLoads(): void {
  while (activeFigurineLoads < FIGURINE_CONCURRENCY && figurineQueue.length > 0) {
    const next = figurineQueue.shift();
    next?.();
  }
}

// Decode one image, retrying a single failure after 700ms
function loadWithRetry(url: string, attempt: number): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      images.set(url, img);
      failed.delete(url);
      resolve();
    };
    img.onerror = () => {
      if (attempt < 1) {
        window.setTimeout(() => {
          void loadWithRetry(url, attempt + 1).then(resolve);
        }, 700);
        return;
      }
      failed.add(url);
      resolve();
    };
    img.src = url;
  });
}

// Load one image through the four-wide queue
function loadOne(url: string): Promise<void> {
  return queueLoad(url, loadQueue, () => activeLoads, (n) => { activeLoads = n; }, pumpLoads);
}

// Load one figurine frame without crowding the first-paint queue
function loadFigurineOne(url: string): Promise<void> {
  return queueLoad(url, figurineQueue, () => activeFigurineLoads, (n) => { activeFigurineLoads = n; }, pumpFigurineLoads);
}

// Share one in-flight decode across a chosen queue
function queueLoad(url: string, queue: Array<() => void>, active: () => number, setActive: (n: number) => void, pump: () => void): Promise<void> {
  const existing = loading.get(url);
  if (existing) return existing;
  if (images.has(url)) return Promise.resolve();
  const task = new Promise<void>((resolve) => {
    queue.push(() => {
      setActive(active() + 1);
      void loadWithRetry(url, 0).then(() => {
        setActive(active() - 1);
        loading.delete(url);
        resolve();
        pump();
      });
    });
    pump();
  });
  loading.set(url, task);
  return task;
}

// Read exact plotAnchor and landmark nodes from the painted board manifest
async function loadBoardManifest(): Promise<void> {
  try {
    const response = await fetch("/assets/board/board-manifest.json");
    if (!response.ok) return;
    const data = (await response.json()) as {
      nodes?: Array<{ id: string; plotAnchor?: { x: number; y: number }; landmarkSprite?: string }>;
    };
    for (const node of data.nodes ?? []) {
      if (node.plotAnchor) plotAnchors.set(node.id, { x: node.plotAnchor.x, y: node.plotAnchor.y });
      if (node.landmarkSprite) landmarkNodes.add(node.id);
    }
  } catch {
    // Keep the baked fallback anchors when the manifest cannot be read
  }
}

// World pixel of a property plot's bottom-center pad
export function plotAnchorWorld(nodeId: string): { x: number; y: number } | null {
  const anchor = plotAnchors.get(nodeId);
  if (!anchor) return null;
  return { x: (anchor.x / 100) * 1600, y: (anchor.y / 100) * 900 };
}

// True when the painted map already carries this node's landmark building
export function hasBakedLandmark(nodeId: string): boolean {
  return landmarkNodes.has(nodeId);
}

const ESSENTIAL_URLS = [
  ...SHEET_HEROES.map((heroId) => heroSheetUrl(heroId)),
  ...SHEET_HEROES.map((heroId) => portraitUrl(heroId)),
];

let secondaryPromise: Promise<void> | null = null;

// Preload the painted map when it is in use, four hero sheets, and four active portraits; music stays out of this burst
export function preloadAssets(): Promise<void> {
  if (preloadPromise) return preloadPromise;
  preloadPromise = Promise.all([...(boardFromSearch(globalThis.location?.search ?? "") === "v5" ? [] : [worldMapUrl()]), ...ESSENTIAL_URLS, ...inlineAssetUrls()].map(loadOne)).then(() => undefined);
  return preloadPromise;
}

const figurineStillPromises = new Map<string, Promise<void>>();
const figurineWalkPromises = new Map<string, Promise<void>>();
const figurineReactPromises = new Map<string, Promise<void>>();

// Read plot anchors after the board opens, without a background image burst
export function preloadSecondaryAssets(): Promise<void> {
  if (secondaryPromise) return secondaryPromise;
  secondaryPromise = (async () => {
    await loadBoardManifest();
    await loadPass13Art();
  })();
  return secondaryPromise;
}

// Resolve once the document load event has fired, so walk frames cannot stall first paint
function afterWindowLoad(): Promise<void> {
  if (typeof document === "undefined" || document.readyState === "complete") return Promise.resolve();
  return new Promise((resolve) => window.addEventListener("load", () => resolve(), { once: true }));
}

// Decode one hero's figurine files once, sharing the in-flight promise
function preloadFigurineSet(heroIds: readonly HeroId[], urlsOf: (ids: readonly HeroId[]) => string[], cache: Map<string, Promise<void>>, afterLoad: boolean): Promise<void> {
  const ids = [...new Set(heroIds)];
  const jobs = ids.map((heroId) => {
    const had = cache.get(heroId);
    if (had) return had;
    const task = (afterLoad ? afterWindowLoad() : Promise.resolve()).then(() => Promise.all(urlsOf([heroId]).map(loadFigurineOne)).then(() => undefined));
    cache.set(heroId, task);
    return task;
  });
  return Promise.all(jobs).then(() => undefined);
}

// Decode standing stills for the heroes in this match
export function preloadFigurineStills(heroIds: readonly HeroId[]): Promise<void> {
  return preloadFigurineSet(heroIds, figurineStillUrls, figurineStillPromises, false);
}

// Decode walk frames for the heroes in this match after first paint
export function preloadFigurineWalk(heroIds: readonly HeroId[]): Promise<void> {
  return preloadFigurineSet(heroIds, figurineWalkUrls, figurineWalkPromises, true);
}

// Decode reaction frames for the heroes in this match after first paint
export function preloadFigurineReact(heroIds: readonly HeroId[]): Promise<void> {
  return preloadFigurineSet(heroIds, figurineReactUrls, figurineReactPromises, true);
}

// Load property art, FX, and tile plates four at a time after the board is up
async function loadPass13Art(): Promise<void> {
  for (const url of propertyArtUrls()) void loadOne(url);
}

// Sprite URL for one owner's deed or L1–L4 building
export function playerBuildingUrl(owner: number, visualLevel: number): string {
  return propertyBuildingUrl(owner, visualLevel);
}

// Queue one decode and resolve with the image, or null after the retry fails
export function queueDecodedImage(url: string): Promise<HTMLImageElement | null> {
  return loadOne(url).then(() => images.get(url) ?? null);
}

// Return a decoded image without starting a new download
export function peekImage(url: string): HTMLImageElement | null {
  if (failed.has(url)) return null;
  const img = images.get(url);
  if (!img || !img.complete || img.naturalWidth === 0) return null;
  return img;
}

// Return a decoded image, or null when it failed or is still loading
export function getImage(url: string): HTMLImageElement | null {
  if (failed.has(url)) return null;
  const img = images.get(url);
  if (!img || !img.complete || img.naturalWidth === 0) {
    if (!loading.has(url)) void loadOne(url);
    return null;
  }
  return img;
}

// Return a decoded figurine frame, fetching it on the figurine queue
export function getFigurineImage(url: string): HTMLImageElement | null {
  if (failed.has(url)) return null;
  const img = images.get(url);
  if (!img || !img.complete || img.naturalWidth === 0) {
    if (!loading.has(url)) void loadFigurineOne(url);
    return null;
  }
  return img;
}

// True when this URL already failed its load and retry
export function imageFailed(url: string): boolean {
  return failed.has(url);
}

// Remember a broken image so the UI can fall back
export function markImageFailed(url: string): void {
  failed.add(url);
  images.delete(url);
}

export function getStandee(heroId: HeroId): HTMLImageElement | null {
  return getImage(standeeUrl(heroId));
}

export function getPortrait(heroId: HeroId): HTMLImageElement | null {
  return getImage(portraitUrl(heroId));
}

export function getBuilding(level: number): HTMLImageElement | null {
  return getImage(boardBuildingUrl(level)) ?? getImage(buildingUrl(Math.max(1, level)));
}

// Decoded 襄阳古镇 painting, or null while it is still loading
export function getWorldMap(): HTMLImageElement | null {
  return getImage(worldMapUrl());
}

export function getSaodiseng(): HTMLImageElement | null {
  return getImage(saodisengUrl());
}

// Decoded 4-direction spritesheet, or null while it is still loading
export function getHeroSheet(heroId: HeroId): HTMLImageElement | null {
  if (!hasHeroSheet(heroId)) return null;
  return getImage(heroSheetUrl(heroId));
}

// Decoded 郭靖 spritesheet, or null while it is still loading
export function getGuojingSheet(): HTMLImageElement | null {
  return getHeroSheet("guojing");
}

export function getItemIcon(itemId: ItemId): HTMLImageElement | null {
  return getImage(itemUrl(itemId)) ?? getImage(uiItemUrl(itemId));
}
